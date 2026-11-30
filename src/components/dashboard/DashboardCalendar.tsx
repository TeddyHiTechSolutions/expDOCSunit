import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileText,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { formatCurrency, formatNumber, getStatusAccent } from '../../lib/tradeUtils';
import type { DocType } from '../../types/domain';
import { Button } from '../ui/primitives';

export interface CalendarDocumentItem {
  id: number;
  docType: DocType;
  documentNumber: string;
  exporterName: string;
  buyerName: string;
  issueDate: string;
  expiryDate: string | null;
  grandTotal: number;
  totalGrossWeight: number;
  currency: string;
  status: string;
}

type EventFilter = 'ALL' | 'ISSUE' | 'EXPIRY';

interface CalendarEvent {
  key: string;
  date: string;
  kind: 'issue' | 'expiry';
  doc: CalendarDocumentItem;
  isExpired: boolean;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function diffDays(fromIso: string, toIso: string): number {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

export function DashboardCalendar({
  documents,
  loading,
  onOpenStudio,
}: {
  documents: CalendarDocumentItem[];
  loading: boolean;
  onOpenStudio: (docType: DocType, id: number) => void;
}) {
  const todayStr = useMemo(() => toLocalDateStr(new Date()), []);
  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState<string>(() => toLocalDateStr(new Date()));
  const [eventFilter, setEventFilter] = useState<EventFilter>('ALL');

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    const add = (date: string, ev: CalendarEvent) => {
      const list = map.get(date) || [];
      list.push(ev);
      map.set(date, list);
    };

    for (const doc of documents) {
      if (doc.issueDate && (eventFilter === 'ALL' || eventFilter === 'ISSUE')) {
        const d = doc.issueDate.slice(0, 10);
        add(d, {
          key: `issue-${doc.docType}-${doc.id}`,
          date: d,
          kind: 'issue',
          doc,
          isExpired: false,
        });
      }

      if (
        doc.docType === 'PI' &&
        doc.expiryDate &&
        doc.status !== 'Cancelled' &&
        (eventFilter === 'ALL' || eventFilter === 'EXPIRY')
      ) {
        const d = doc.expiryDate.slice(0, 10);
        add(d, {
          key: `expiry-${doc.docType}-${doc.id}`,
          date: d,
          kind: 'expiry',
          doc,
          isExpired: d < todayStr,
        });
      }
    }

    for (const [k, list] of map.entries()) {
      list.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'expiry' ? -1 : 1;
        return a.doc.documentNumber.localeCompare(b.doc.documentNumber);
      });
      map.set(k, list);
    }
    return map;
  }, [documents, eventFilter, todayStr]);

  const upcomingExpirations = useMemo(() => {
    return documents
      .filter((d) => d.docType === 'PI' && Boolean(d.expiryDate) && d.status !== 'Cancelled')
      .map((d) => {
        const expDate = (d.expiryDate as string).slice(0, 10);
        return {
          doc: d,
          expDate,
          daysLeft: diffDays(todayStr, expDate),
        };
      })
      .filter((item) => item.daysLeft >= -7 && item.daysLeft <= 45)
      .sort((a, b) => a.expDate.localeCompare(b.expDate));
  }, [documents, todayStr]);

  const calendarCells = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

    const cells: Array<{ dateStr: string; dayNum: number; inMonth: boolean }> = [];
    for (let i = 0; i < totalCells; i++) {
      const cellDate = new Date(year, month, 1 - startOffset + i);
      cells.push({
        dateStr: toLocalDateStr(cellDate),
        dayNum: cellDate.getDate(),
        inMonth: cellDate.getMonth() === month,
      });
    }
    return cells;
  }, [viewMonth]);

  const monthLabel = viewMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const selectedEvents = eventsByDate.get(selectedDate) || [];
  const selectedDateFormatted = parseIsoDate(selectedDate).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const shiftMonth = (delta: number) => {
    setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  const jumpToToday = () => {
    const now = new Date();
    setViewMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDate(todayStr);
  };

  const jumpToDate = (iso: string) => {
    const d = parseIsoDate(iso);
    setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setSelectedDate(iso);
  };

  return (
    <section
      aria-label="Document Issue and Proforma Invoice Expiration Calendar"
      className="bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="px-3.5 sm:px-4 py-3 sm:py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-blue-700 shrink-0" />
          <span>Document Calendar</span>
        </h2>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-between lg:justify-end">
          {/* Event Type Filter */}
          <div className="inline-flex max-w-full overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
            {(
              [
                { id: 'ALL', label: 'All Events' },
                { id: 'ISSUE', label: 'Issue Dates' },
                { id: 'EXPIRY', label: 'PI Expirations' },
              ] as Array<{ id: EventFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setEventFilter(opt.id)}
                className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  eventFilter === opt.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Month Navigation */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-[104px] sm:min-w-[126px] text-center text-xs font-semibold text-slate-900">
              {monthLabel}
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-8 px-2.5 text-xs" onClick={jumpToToday}>
              Today
            </Button>
          </div>
        </div>
      </div>

      {/* Main Split: Calendar Grid + Agenda / Expirations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        {/* Calendar Grid */}
        <div className="lg:col-span-8 p-3 sm:p-4">
          {/* Legend */}
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 mb-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-blue-600" />
              <span>Document Issue Date</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
              <span>Upcoming PI Expiration</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-rose-600" />
              <span>Expired PI</span>
            </span>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 border-t border-l border-slate-200 bg-slate-50">
            {WEEKDAYS.map((day) => (
              <div
                key={day}
                className="py-2 px-1 text-center text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-r border-b border-slate-200"
              >
                {day}
              </div>
            ))}
          </div>

          {/* Day Cells */}
          {loading ? (
            <div className="border-x border-b border-slate-200 py-16 text-center text-xs text-slate-500">
              Loading calendar events...
            </div>
          ) : (
            <div className="grid grid-cols-7 border-l border-slate-200">
              {calendarCells.map((cell) => {
                const dayEvents = eventsByDate.get(cell.dateStr) || [];
                const isToday = cell.dateStr === todayStr;
                const isSelected = cell.dateStr === selectedDate;
                const hasIssue = dayEvents.some((e) => e.kind === 'issue');
                const hasUpcomingExp = dayEvents.some((e) => e.kind === 'expiry' && !e.isExpired);
                const hasExpired = dayEvents.some((e) => e.kind === 'expiry' && e.isExpired);

                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    onClick={() => setSelectedDate(cell.dateStr)}
                    className={`group text-left border-r border-b border-slate-200 p-1 sm:p-1.5 min-h-[46px] sm:min-h-[56px] md:min-h-[96px] flex flex-col justify-between transition-colors cursor-pointer focus:outline-none ${
                      isSelected
                        ? 'bg-blue-50/70 ring-1 ring-inset ring-blue-600'
                        : cell.inMonth
                          ? 'bg-white hover:bg-slate-50'
                          : 'bg-slate-50/60 hover:bg-slate-100/60'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`inline-flex items-center justify-center h-5 min-w-[20px] px-1 rounded text-[11px] font-mono tabular-nums ${
                          isToday
                            ? 'bg-slate-900 text-white font-bold'
                            : cell.inMonth
                              ? 'text-slate-800 font-medium'
                              : 'text-slate-400'
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                      {dayEvents.length > 0 && (
                        <span className="hidden md:inline text-[10px] font-mono text-slate-400">
                          {dayEvents.length}
                        </span>
                      )}
                    </div>

                    {/* Mobile Compact Dots (< md) */}
                    <div className="flex md:hidden items-center justify-center gap-1 pt-1 min-h-[14px]">
                      {hasIssue && <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />}
                      {hasUpcomingExp && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
                      {hasExpired && <span className="h-1.5 w-1.5 rounded-full bg-rose-600" />}
                    </div>

                    {/* Desktop Event Chips (md+) */}
                    <div className="hidden md:flex flex-col gap-1 mt-1 w-full overflow-hidden">
                      {dayEvents.slice(0, 2).map((ev) => {
                        const chipStyle =
                          ev.kind === 'expiry'
                            ? ev.isExpired
                              ? 'bg-rose-50 text-rose-800 border-rose-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-blue-50 text-blue-800 border-blue-200';
                        return (
                          <div
                            key={ev.key}
                            title={`${ev.kind === 'expiry' ? 'PI Expires' : 'Issued'}: ${ev.doc.documentNumber} — ${ev.doc.buyerName}`}
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono truncate leading-tight ${chipStyle}`}
                          >
                            {ev.kind === 'expiry' ? 'Exp ' : ''}
                            {ev.doc.documentNumber}
                          </div>
                        );
                      })}
                      {dayEvents.length > 2 && (
                        <div className="text-[10px] font-mono text-slate-500 px-1">
                          +{dayEvents.length - 2} more
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Side Panel: Selected Date Agenda + Upcoming PI Expirations */}
        <div className="lg:col-span-4 flex flex-col divide-y divide-slate-200 bg-slate-50/40">
          {/* Selected Date Events */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Selected Date
                </div>
                <div className="text-sm font-semibold text-slate-900">{selectedDateFormatted}</div>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {selectedEvents.length} {selectedEvents.length === 1 ? 'event' : 'events'}
              </span>
            </div>

            {selectedEvents.length === 0 ? (
              <div className="bg-white border border-dashed border-slate-200 rounded-md p-4 text-center text-xs text-slate-500">
                No documents issued or expiring on this date.
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                {selectedEvents.map((ev) => {
                  const st = getStatusAccent(ev.doc.status);
                  const isExp = ev.kind === 'expiry';
                  return (
                    <button
                      key={ev.key}
                      type="button"
                      onClick={() => onOpenStudio(ev.doc.docType, ev.doc.id)}
                      className="w-full text-left bg-white border border-slate-200 hover:border-blue-300 rounded-md p-2.5 transition-colors cursor-pointer space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`h-2 w-2 rounded-full shrink-0 ${
                              isExp
                                ? ev.isExpired
                                  ? 'bg-rose-600'
                                  : 'bg-amber-500'
                                : 'bg-blue-600'
                            }`}
                          />
                          <span className="font-mono text-xs font-semibold text-blue-700 truncate">
                            {ev.doc.documentNumber}
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded shrink-0 ${
                            isExp
                              ? ev.isExpired
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-amber-50 text-amber-800'
                              : 'bg-blue-50 text-blue-700'
                          }`}
                        >
                          {isExp ? (ev.isExpired ? 'PI Expired' : 'PI Expires') : 'Issued'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-800 font-medium truncate">
                        {ev.doc.buyerName}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className={st.text}>{st.label}</span>
                        <span className="font-mono tabular-nums text-slate-700">
                          {ev.doc.docType === 'PL'
                            ? `${formatNumber(ev.doc.totalGrossWeight, 2)} kg`
                            : formatCurrency(ev.doc.grandTotal, ev.doc.currency)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upcoming Proforma Invoice Expirations */}
          <div className="p-4 space-y-3 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                <span>Upcoming PI Expirations</span>
              </h3>
              <span className="text-[11px] font-mono text-slate-400">Next 45d</span>
            </div>

            {upcomingExpirations.length === 0 ? (
              <div className="bg-white border border-dashed border-slate-200 rounded-md p-4 text-center text-xs text-slate-500 flex flex-col items-center gap-1">
                <FileText className="h-4 w-4 text-slate-300" />
                <span>No Proforma Invoices expiring soon.</span>
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                {upcomingExpirations.map(({ doc, expDate, daysLeft }) => {
                  const urgencyText =
                    daysLeft < 0
                      ? `Expired ${Math.abs(daysLeft)}d ago`
                      : daysLeft === 0
                        ? 'Expires today'
                        : daysLeft === 1
                          ? 'Expires tomorrow'
                          : `In ${daysLeft} days`;
                  const urgencyClass =
                    daysLeft < 0
                      ? 'text-rose-700 bg-rose-50 border-rose-200'
                      : daysLeft <= 7
                        ? 'text-amber-800 bg-amber-50 border-amber-200'
                        : 'text-slate-700 bg-slate-100 border-slate-200';

                  return (
                    <div
                      key={`upcoming-${doc.id}`}
                      className="bg-white border border-slate-200 rounded-md p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => jumpToDate(expDate)}
                          className="font-mono text-xs font-semibold text-slate-900 hover:text-blue-700 cursor-pointer truncate"
                          title="Highlight date on calendar"
                        >
                          {doc.documentNumber}
                        </button>
                        <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 ${urgencyClass}`}>
                          {urgencyText}
                        </span>
                      </div>
                      <div className="text-xs text-slate-700 truncate">{doc.buyerName}</div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                        <span className="font-mono">{expDate}</span>
                        <button
                          type="button"
                          onClick={() => onOpenStudio('PI', doc.id)}
                          className="inline-flex items-center gap-0.5 font-medium text-blue-700 hover:underline cursor-pointer"
                        >
                          <span>Open PI</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
