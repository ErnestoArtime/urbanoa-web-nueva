import { OperationType } from './operation-type';

export interface OperationPaymentBreakdown {
  walletAmount: number;
  cardAmount: number;
  cardLabel?: string;
}

export interface Operation {
  id: string;
  operationNumber?: string;
  type: OperationType;
  plate: string | null;
  date: string;
  operationDate?: string;
  operationTime?: string;
  amount: number;
  paymentMethod?: number;
  newBalance?: number;
  zone: string | null;
  relatedOperationId?: string;
  cardId?: string;
  cardLabel?: string;
  paymentBreakdown?: OperationPaymentBreakdown;
  durationLabel?: string;
  startTime?: string;
  endTime?: string;
  startDate?: string;
  endDate?: string;
  contractId?: number;
  contractName?: string;
  fineNumber?: string;
  fineProcessingDate?: string;
  fineArticle?: string;
  fineVehicleColor?: string;
  fineVehicleMake?: string;
  fineStatus?: 1 | 2 | 3;
  fineStreet?: string;
  fineStreetNumber?: string;
  fineValidDate?: string;
  fineAmount?: number;
  cityId?: number;
  cityName?: string;
  zoneId?: number;
  zoneName?: string;
  sectorId?: number;
  sectorName?: string;
  sectorColor?: string;
  latitude?: number;
  longitude?: number;
  /** Backend classification: 1 = historical, 2 = active, 3 = future. */
  timePeriod?: 1 | 2 | 3;
  /** Backend unpark option: 0 = hidden, 1 = disabled, 2 = enabled. */
  refundable?: 0 | 1 | 2;
  /** Backend extension option: 0 = hidden, 1 = disabled, 2 = enabled. */
  extension?: 0 | 1 | 2;
  ticketId?: number;
  ticketName?: string;
  street?: string;
}

export function operationTime(operation: Operation): string {
  return operation.operationTime ?? operation.startTime ?? operation.endTime ?? '';
}

export function isParkingOperation(operation: Operation): boolean {
  return operation.type === OperationType.PARKING || operation.type === OperationType.PARKING_EXTENSION;
}

export function isFreeParkingOperation(operation: Operation): boolean {
  return isParkingOperation(operation) && Math.abs(operation.amount) < 0.005;
}
