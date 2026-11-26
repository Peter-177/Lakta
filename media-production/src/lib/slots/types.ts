export type SlotStatus = 'available' | 'reserved' | 'past' | 'closed';

export interface SlotWindow {
  operatingDayDate: string;
  slotIndex: number;
  startCairoTime: string;
  startUtc: string;
  endUtc: string;
  status: SlotStatus;
}

export interface GetDaySlotsInput {
  operatingDayDate: string;
  studioTimezone: string;
}

export interface GetAvailabilityInput {
  studioId: string;
  fromDate: string;
  toDate: string;
}

export type GetAvailabilityResult =
  | { ok: true; slots: SlotWindow[] }
  | { ok: false; error: 'INVALID_DATE_RANGE' | 'STUDIO_NOT_FOUND' | 'INTERNAL' };
