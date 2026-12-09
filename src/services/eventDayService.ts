export interface EventChecklistStatus {
  outboundChecked: boolean;
  returnChecked: boolean;
}

export interface EventTimelineStep {
  id: string;
  time: string; // HH:MM
  title: string;
  notes?: string;
  done: boolean;
}

export interface EventDayRecord {
  eventId: string;
  selectedRecipeId?: string;
  checklistByItemKey: Record<string, EventChecklistStatus>;
  timeline: EventTimelineStep[];
  updatedAt: string;
}

const EVENT_DAY_STORAGE_KEY = 'metodo_bel_event_day_v1';

export function createDefaultTimeline(): EventTimelineStep[] {
  return [
    {
      id: 'tl-1',
      time: '14:00',
      title: 'Montagem & Descarregamento',
      notes: 'Conferir mesa de buffet, cozinha de apoio e louças',
      done: false,
    },
    {
      id: 'tl-2',
      time: '16:30',
      title: 'Chegada da Equipe & Briefing',
      notes: 'Check-in de garçons, cozinha e alinhamento do maître',
      done: false,
    },
    {
      id: 'tl-3',
      time: '19:00',
      title: 'Abertura / Coquetel Volante',
      notes: 'Canapés frios, espumante e estação de boas-vindas',
      done: false,
    },
    {
      id: 'tl-4',
      time: '20:45',
      title: 'Serviço de Jantar Principal',
      notes: 'Reposição contínua de réchauds e pratos quentes',
      done: false,
    },
    {
      id: 'tl-5',
      time: '22:30',
      title: 'Sobremesas & Mesa de Café',
      notes: 'Abertura de doces, bolo e café colonial',
      done: false,
    },
    {
      id: 'tl-6',
      time: '01:00',
      title: 'Desmontagem & Conferência de Retorno',
      notes: 'Checar quebras de acervo e carregamento do caminhão',
      done: false,
    },
  ];
}

function readAllRecords(): Record<string, EventDayRecord> {
  try {
    const raw = window.localStorage.getItem(EVENT_DAY_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, EventDayRecord>;
  } catch {
    return {};
  }
}

function writeAllRecords(records: Record<string, EventDayRecord>): void {
  try {
    window.localStorage.setItem(EVENT_DAY_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore quota errors
  }
}

export const eventDayService = {
  getEventDayRecord(eventId: string): EventDayRecord {
    const all = readAllRecords();
    if (all[eventId]) {
      return {
        ...all[eventId],
        checklistByItemKey: { ...all[eventId].checklistByItemKey },
        timeline: all[eventId].timeline.map((step) => ({ ...step })),
      };
    }
    return {
      eventId,
      checklistByItemKey: {},
      timeline: createDefaultTimeline(),
      updatedAt: new Date().toISOString(),
    };
  },

  saveEventDayRecord(record: EventDayRecord): EventDayRecord {
    const all = readAllRecords();
    const next: EventDayRecord = {
      ...record,
      updatedAt: new Date().toISOString(),
    };
    all[record.eventId] = next;
    writeAllRecords(all);
    return next;
  },
};
