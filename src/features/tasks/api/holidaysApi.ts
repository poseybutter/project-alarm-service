import { apiFetch } from "@/shared/api/client";

export type HolidaysResponse = {
    year: number;
    source: "google" | "static";
    dates: string[];
    names: Record<string, string>;
    reason?: string;
};

export function fetchHolidays(year: number) {
    return apiFetch<HolidaysResponse>(`/api/holidays?year=${year}`);
}
