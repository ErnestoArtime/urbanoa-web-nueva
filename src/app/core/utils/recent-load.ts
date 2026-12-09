export const RECENT_LOAD_MS = 30_000;

export class RecentLoad {
  private at = 0;

  mark(): void {
    this.at = Date.now();
  }

  clear(): void {
    this.at = 0;
  }

  fresh(): boolean {
    const age = Date.now() - this.at;
    return this.at > 0 && age >= 0 && age < RECENT_LOAD_MS;
  }
}
