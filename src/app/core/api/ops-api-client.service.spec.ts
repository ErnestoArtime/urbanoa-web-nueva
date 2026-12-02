import { OpsApiClient } from './ops-api-client.service';
import { OpsApiError } from './ops-api.types';
import { OpsSessionService } from './ops-session.service';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConnectivityService } from '../services/connectivity.service';
import { TranslationService } from '../services/translation.service';
import { WindowSessionService } from '../services/window-session.service';
import { OPS_ENDPOINTS } from './ops-endpoints';

interface RetryClient {
  waitForRetry(delay: number, signal: AbortSignal, endpoint: string): Promise<void>;
}

describe('OpsApiClient', () => {
  let client: OpsApiClient;

  const success = () => new Response(JSON.stringify({ value: 0, isSuccess: true, error: null }), { status: 200 });

  it('recovers a read-only POST after a transport failure', async () => {
    const pause = spyOn(client as unknown as RetryClient, 'waitForRetry').and.resolveTo();
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.reject(new TypeError('Network failed')),
      Promise.resolve(success()),
    );
    await expectAsync(client.post(OPS_ENDPOINTS.user.operations, { page: 1 })).toBeResolvedTo(0);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(pause.calls.first().args[0]).toBeGreaterThanOrEqual(500);
    expect(pause.calls.first().args[0]).toBeLessThanOrEqual(750);
  });

  it('stops after three retries and keeps the final error', async () => {
    const pause = spyOn(client as unknown as RetryClient, 'waitForRetry').and.resolveTo();
    const fetchSpy = spyOn(globalThis, 'fetch').and.callFake(async () => new Response('', { status: 503 }));
    await expectAsync(client.get(OPS_ENDPOINTS.wallet.credit)).toBeRejectedWith(jasmine.objectContaining({ kind: 'http', status: 503 }));
    expect(fetchSpy).toHaveBeenCalledTimes(4);
    const delays = pause.calls.allArgs().map((args) => args[0]);
    expect(delays.length).toBe(3);
    [500, 1000, 2000].forEach((base, index) => {
      expect(delays[index]).toBeGreaterThanOrEqual(base);
      expect(delays[index]).toBeLessThanOrEqual(base * 1.5);
    });
  });

  it('never retries mutations, login, or payment quotes', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').and.callFake(async () => new Response('', { status: 503 }));
    for (const endpoint of [
      OPS_ENDPOINTS.auth.login,
      OPS_ENDPOINTS.wallet.recharge,
      OPS_ENDPOINTS.parking.confirmParking,
      OPS_ENDPOINTS.parking.confirmUnparking,
      OPS_ENDPOINTS.parking.queryUnparking,
    ]) {
      await expectAsync(client.post(endpoint, {})).toBeRejectedWithError(OpsApiError);
    }
    expect(fetchSpy).toHaveBeenCalledTimes(5);
  });

  it('does not retry business errors, invalid responses or permanent HTTP failures', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch');
    for (const response of [
      new Response('', { status: 401 }),
      new Response('not JSON'),
      new Response(JSON.stringify({ value: null, isSuccess: false, error: { code: -9 } })),
    ]) {
      fetchSpy.and.resolveTo(response);
      await expectAsync(client.get(OPS_ENDPOINTS.wallet.credit)).toBeRejectedWithError(OpsApiError);
    }
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('cancels the retry delay when the session changes', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').and.callFake(async () => new Response('', { status: 503 }));
    let delayStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      delayStarted = resolve;
    });
    const originalPause = (client as unknown as RetryClient).waitForRetry.bind(client);
    spyOn(client as unknown as RetryClient, 'waitForRetry').and.callFake((...args: Parameters<RetryClient['waitForRetry']>) => {
      delayStarted();
      return originalPause(...args);
    });
    const request = client.get(OPS_ENDPOINTS.wallet.credit);
    await started;
    TestBed.inject(OpsSessionService).setToken('another-account');
    await expectAsync(request).toBeRejectedWith(jasmine.objectContaining({ kind: 'abort' }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('retries a query timeout with a fresh request', async () => {
    spyOn(client as unknown as RetryClient, 'waitForRetry').and.resolveTo();
    let attempts = 0;
    spyOn(globalThis, 'fetch').and.callFake((_input, init) => {
      if (++attempts === 2) return Promise.resolve(success());
      return new Promise<Response>((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true }),
      );
    });
    await expectAsync(client.get(OPS_ENDPOINTS.wallet.credit, { timeoutMs: 1 })).toBeResolvedTo(0);
    expect(attempts).toBe(2);
  });

  it('does not accept or retry data when the session changes while reading the body', async () => {
    const response = success();
    spyOn(response, 'json').and.callFake(async () => {
      TestBed.inject(OpsSessionService).setToken('new-account');
      return { value: 100, isSuccess: true, error: null };
    });
    const fetchSpy = spyOn(globalThis, 'fetch').and.resolveTo(response);
    await expectAsync(client.get(OPS_ENDPOINTS.wallet.credit)).toBeRejectedWith(jasmine.objectContaining({ kind: 'abort' }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        OpsApiClient,
        OpsSessionService,
        { provide: ConnectivityService, useValue: { reportSuccess: () => undefined, reportTransportFailure: () => undefined } },
      ],
    });
    client = TestBed.inject(OpsApiClient);
  });

  it('unwraps a successful APK response', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(JSON.stringify({ value: { count: 2 }, isSuccess: true, error: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expectAsync(client.get<{ count: number }>('test')).toBeResolvedTo({ count: 2 });
  });

  it('rejects an authenticated request before sending it from an inactive window', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch');
    await expectAsync(client.get('private-endpoint', { token: 'old-token' })).toBeRejectedWith(jasmine.objectContaining({ kind: 'abort' }));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects a late authenticated response after another window takes ownership', async () => {
    const windowSession = TestBed.inject(WindowSessionService);
    windowSession.activate();
    const owner = windowSession.paymentOwner();
    TestBed.inject(OpsSessionService).setToken('old-token');
    spyOn(globalThis, 'fetch').and.callFake(async () => {
      const key = Object.keys(localStorage).find(
        (item) => item.startsWith('urbanoa.auth.active-window.') && localStorage.getItem(item) === owner,
      )!;
      localStorage.setItem(key, 'other-window');
      return new Response(JSON.stringify({ value: { balance: 999 }, isSuccess: true, error: null }), { status: 200 });
    });
    await expectAsync(client.get('private-endpoint', { token: 'old-token' })).toBeRejectedWith(jasmine.objectContaining({ kind: 'abort' }));
  });

  it('does not admit a response from a previous account after a token change in the same window', async () => {
    TestBed.inject(WindowSessionService).activate();
    const session = TestBed.inject(OpsSessionService);
    session.setToken('old-token');
    spyOn(globalThis, 'fetch').and.callFake(async () => {
      session.setToken('new-token');
      return new Response(JSON.stringify({ value: { privateData: true }, isSuccess: true, error: null }), { status: 200 });
    });
    await expectAsync(client.get('private-endpoint', { token: 'old-token' })).toBeRejectedWith(jasmine.objectContaining({ kind: 'abort' }));
  });

  it('rejects an HTTP 200 backend error', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(
        JSON.stringify({
          value: null,
          isSuccess: false,
          error: { code: -9, type: 2, message_ES: 'Error genérico' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expectAsync(client.post('test', {})).toBeRejectedWithError(OpsApiError, 'Error genérico');
  });

  for (const status of [200, 400, 500]) {
    it(`preserves the translated business payload and status for HTTP ${status}`, async () => {
      const backendError = {
        code: -2,
        type: 1,
        message_ES: 'Máximo consumido',
        message_EU: 'Gehienezkoa',
        message_FR: 'Maximum',
        message_EN: 'Maximum used',
      };
      const fetchSpy = spyOn(globalThis, 'fetch').and.resolveTo(
        new Response(JSON.stringify({ value: null, isSuccess: false, error: backendError }), { status }),
      );
      await expectAsync(client.post(OPS_ENDPOINTS.user.operations, {})).toBeRejectedWith(
        jasmine.objectContaining({
          kind: status === 200 ? 'backend' : 'http',
          status,
          backendError,
          message: backendError.message_ES,
        }),
      );
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  }

  it('notifies when the backend reports an expired session with code -231', async () => {
    const sessionExpired = jasmine.createSpy('sessionExpired');
    window.addEventListener('urbanoa:session-expired', sessionExpired);
    spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(
        JSON.stringify({
          value: null,
          isSuccess: false,
          error: { code: -231, type: 4, message_ES: 'Login inválido, token caducado' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    try {
      await expectAsync(client.get('QueryUserPlatesAPI')).toBeRejectedWithError(OpsApiError, 'Login inválido, token caducado');
      expect(sessionExpired).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('urbanoa:session-expired', sessionExpired);
    }
  });

  it('reports -27 as an inconsistent backend answer instead of relaying the app update message', async () => {
    const sessionExpired = jasmine.createSpy('sessionExpired');
    window.addEventListener('urbanoa:session-expired', sessionExpired);
    const logError = spyOn(console, 'error');
    const expected = TestBed.inject(TranslationService).translate('errors.opsVersionRejected');
    const outdated = (status: number) =>
      new Response(
        JSON.stringify({ value: null, isSuccess: false, error: { code: -27, type: 4, message_ES: 'Actualiza la aplicación' } }),
        {
          status,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    spyOn(globalThis, 'fetch').and.returnValues(Promise.resolve(outdated(200)), Promise.resolve(outdated(400)));

    try {
      await expectAsync(client.post(OPS_ENDPOINTS.auth.login, {})).toBeRejectedWith(
        jasmine.objectContaining({ kind: 'backend', message: expected, backendError: jasmine.objectContaining({ code: -27 }) }),
      );
      await expectAsync(client.post(OPS_ENDPOINTS.parking.confirmParking, {})).toBeRejectedWith(
        jasmine.objectContaining({ kind: 'http', status: 400, message: expected }),
      );
      expect(logError).toHaveBeenCalledTimes(2);
      expect(sessionExpired).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('urbanoa:session-expired', sessionExpired);
    }
  });

  describe('session revalidation after an ambiguous write failure', () => {
    const envelope = (code: number) =>
      new Response(JSON.stringify({ value: null, isSuccess: false, error: { code, type: 1, message_ES: 'Error' } }), { status: 200 });

    beforeEach(() => {
      TestBed.inject(WindowSessionService).activate();
      TestBed.inject(OpsSessionService).setToken('live-token');
    });

    it('probes the session after -9 on a write and logs out when the probe reports -23', async () => {
      const sessionExpired = jasmine.createSpy('sessionExpired');
      window.addEventListener('urbanoa:session-expired', sessionExpired);
      const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(Promise.resolve(envelope(-9)), Promise.resolve(envelope(-23)));
      try {
        await expectAsync(client.post(OPS_ENDPOINTS.wallet.recharge, {}, { token: 'live-token' })).toBeRejectedWith(
          jasmine.objectContaining({ kind: 'backend' }),
        );
        expect(fetchSpy).toHaveBeenCalledTimes(2);
        expect(String(fetchSpy.calls.argsFor(1)[0])).toContain(OPS_ENDPOINTS.user.query);
        expect(sessionExpired).toHaveBeenCalledTimes(1);
      } finally {
        window.removeEventListener('urbanoa:session-expired', sessionExpired);
      }
    });

    it('keeps the generic error and the session when the probe succeeds', async () => {
      const sessionExpired = jasmine.createSpy('sessionExpired');
      window.addEventListener('urbanoa:session-expired', sessionExpired);
      spyOn(globalThis, 'fetch').and.returnValues(Promise.resolve(envelope(-9)), Promise.resolve(success()));
      try {
        await expectAsync(client.post(OPS_ENDPOINTS.wallet.recharge, {}, { token: 'live-token' })).toBeRejectedWith(
          jasmine.objectContaining({ kind: 'backend' }),
        );
        expect(sessionExpired).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener('urbanoa:session-expired', sessionExpired);
      }
    });

    it('probes after -9 delivered with a non-200 HTTP status', async () => {
      const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
        Promise.resolve(
          new Response(JSON.stringify({ value: null, isSuccess: false, error: { code: -9, type: 2, message_ES: 'Error' } }), {
            status: 400,
          }),
        ),
        Promise.resolve(success()),
      );
      await expectAsync(client.post(OPS_ENDPOINTS.wallet.recharge, {}, { token: 'live-token' })).toBeRejected();
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('probes after -9 on an account data read and logs out when the probe reports -23', async () => {
      const sessionExpired = jasmine.createSpy('sessionExpired');
      window.addEventListener('urbanoa:session-expired', sessionExpired);
      const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(Promise.resolve(envelope(-9)), Promise.resolve(envelope(-23)));
      try {
        await expectAsync(client.post(OPS_ENDPOINTS.user.operations, {}, { token: 'live-token' })).toBeRejected();
        expect(fetchSpy).toHaveBeenCalledTimes(2);
        expect(sessionExpired).toHaveBeenCalledTimes(1);
      } finally {
        window.removeEventListener('urbanoa:session-expired', sessionExpired);
      }
    });

    it('does not probe after -9 on public parking reads or on the probe endpoint itself', async () => {
      const fetchSpy = spyOn(globalThis, 'fetch').and.callFake(async () => envelope(-9));
      await expectAsync(client.post(OPS_ENDPOINTS.parking.streets, {}, { token: 'live-token' })).toBeRejected();
      await expectAsync(client.get(OPS_ENDPOINTS.user.query, { token: 'live-token' })).toBeRejected();
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('does not probe for other backend codes', async () => {
      const fetchSpy = spyOn(globalThis, 'fetch').and.resolveTo(envelope(-2));
      await expectAsync(client.post(OPS_ENDPOINTS.wallet.recharge, {}, { token: 'live-token' })).toBeRejected();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('getOrNull resolves to null on a successful envelope without data', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(JSON.stringify({ value: null, isSuccess: true, error: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expectAsync(client.getOrNull('test')).toBeResolvedTo(null);
  });

  it('getOrNull still throws on backend errors and HTTP failures', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(
        JSON.stringify({
          value: null,
          isSuccess: false,
          error: { code: -9, type: 2, message_ES: 'Error genérico' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expectAsync(client.getOrNull('test')).toBeRejectedWithError(OpsApiError, 'Error genérico');

    (globalThis.fetch as jasmine.Spy).and.resolveTo(new Response('{"Message":"Error."}', { status: 500 }));

    await expectAsync(client.getOrNull('test')).toBeRejectedWithError(OpsApiError);
  });

  it('aborts active requests when the OPS session is cleared', async () => {
    const session = new OpsSessionService();
    session.setToken('session-token');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: OpsSessionService, useValue: session }, OpsApiClient],
    });
    client = TestBed.inject(OpsApiClient);
    let requestSignal: AbortSignal | undefined;
    spyOn(globalThis, 'fetch').and.callFake((_input, init) => {
      requestSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        requestSignal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    });

    const request = client.get('test');
    session.clear();

    await expectAsync(request).toBeRejectedWith(jasmine.objectContaining({ name: 'OpsApiError', kind: 'abort' }));
    expect(requestSignal?.aborted).toBeTrue();
  });

  it('distinguishes a request timeout from other aborts', async () => {
    spyOn(globalThis, 'fetch').and.callFake((_input, init) => {
      const signal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    });

    const request = client.get('slow-endpoint', { timeoutMs: 1 });

    await expectAsync(request).toBeRejectedWith(
      jasmine.objectContaining({ name: 'OpsApiError', kind: 'timeout', endpoint: 'slow-endpoint' }),
    );
  });
});
