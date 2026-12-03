import { joinParts } from './join-parts';

export function ticketLocationLabel(ticket: {
  cityName?: string;
  contractName?: string;
  zoneName?: string;
  sectorName?: string;
  zone?: string | null;
}): string {
  return joinParts([ticket.cityName || ticket.contractName, ticket.zoneName?.trim() || ticket.sectorName?.trim() || ticket.zone]);
}
