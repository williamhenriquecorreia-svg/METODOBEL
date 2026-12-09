import type { EventItem } from '../types';
import { computeConfirmedCrewPayroll } from '../modules/equipe/equipeEngine';
import type {
  CrewRole,
  EventCrewAssignment,
  FreelancerProfile,
  ShiftStatus,
} from '../modules/equipe/types';
import { financeService } from './financeService';

const STORAGE_KEY = 'buffetech_equipe_v2';
const LEGACY_STORAGE_KEY = 'metodo_bel_equipe_v1';

interface EquipeDb {
  freelancers: FreelancerProfile[];
  assignments: EventCrewAssignment[];
}

function readDb(): EquipeDb {
  try {
    if (window.localStorage.getItem(LEGACY_STORAGE_KEY)) {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { freelancers: [], assignments: [] };
    const parsed = JSON.parse(raw) as EquipeDb;
    return {
      freelancers: Array.isArray(parsed.freelancers) ? parsed.freelancers : [],
      assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
    };
  } catch {
    return { freelancers: [], assignments: [] };
  }
}

function writeDb(db: EquipeDb): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota errors
  }
}

const delay = (ms = 25) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const equipeService = {
  async getCompanyEquipeData(companyId: string): Promise<{
    freelancers: FreelancerProfile[];
    assignments: EventCrewAssignment[];
  }> {
    await delay();
    const db = readDb();
    return {
      freelancers: db.freelancers.filter((f) => f.companyId === companyId).map((f) => ({ ...f })),
      assignments: db.assignments.filter((a) => a.companyId === companyId).map((a) => ({ ...a })),
    };
  },

  async saveFreelancer(
    companyId: string,
    input: {
      id?: string;
      name: string;
      role: CrewRole;
      whatsapp: string;
      dailyRate: number;
      pixKey: string;
      rating: number;
      notes?: string;
    }
  ): Promise<FreelancerProfile> {
    await delay();
    const db = readDb();
    const now = new Date().toISOString();

    if (input.id) {
      const idx = db.freelancers.findIndex((f) => f.id === input.id);
      if (idx === -1) throw new Error('Profissional não encontrado.');
      const updated: FreelancerProfile = {
        ...db.freelancers[idx],
        name: input.name.trim(),
        role: input.role,
        whatsapp: input.whatsapp.trim(),
        dailyRate: Math.round(input.dailyRate * 100) / 100,
        pixKey: input.pixKey.trim(),
        rating: Math.min(5, Math.max(1, Math.round(input.rating))),
        notes: input.notes?.trim(),
      };
      db.freelancers[idx] = updated;
      writeDb(db);
      return updated;
    }

    const created: FreelancerProfile = {
      id: `fr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      companyId,
      name: input.name.trim(),
      role: input.role,
      whatsapp: input.whatsapp.trim(),
      dailyRate: Math.round(input.dailyRate * 100) / 100,
      pixKey: input.pixKey.trim(),
      rating: Math.min(5, Math.max(1, Math.round(input.rating))),
      notes: input.notes?.trim(),
      createdAt: now,
    };
    db.freelancers = [created, ...db.freelancers];
    writeDb(db);
    return created;
  },

  async deleteFreelancer(freelancerId: string): Promise<void> {
    await delay();
    const db = readDb();
    db.freelancers = db.freelancers.filter((f) => f.id !== freelancerId);
    db.assignments = db.assignments.filter((a) => a.freelancerId !== freelancerId);
    writeDb(db);
  },

  async assignFreelancerToEvent(input: {
    companyId: string;
    eventId: string;
    freelancerId: string;
    role: CrewRole;
    arrivalTime: string;
    dailyRate: number;
  }): Promise<EventCrewAssignment> {
    await delay();
    const db = readDb();
    const created: EventCrewAssignment = {
      id: `asg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      companyId: input.companyId,
      eventId: input.eventId,
      freelancerId: input.freelancerId,
      role: input.role,
      arrivalTime: input.arrivalTime,
      dailyRate: Math.round(input.dailyRate * 100) / 100,
      status: 'CONVIDADO',
      postedToFinance: false,
      createdAt: new Date().toISOString(),
    };
    db.assignments = [created, ...db.assignments];
    writeDb(db);
    return created;
  },

  async updateAssignmentStatus(
    assignmentId: string,
    status: ShiftStatus
  ): Promise<EventCrewAssignment> {
    await delay();
    const db = readDb();
    const idx = db.assignments.findIndex((a) => a.id === assignmentId);
    if (idx === -1) throw new Error('Escala não encontrada.');
    const updated: EventCrewAssignment = {
      ...db.assignments[idx],
      status,
    };
    db.assignments[idx] = updated;
    writeDb(db);
    return updated;
  },

  async removeAssignment(assignmentId: string): Promise<void> {
    await delay();
    const db = readDb();
    db.assignments = db.assignments.filter((a) => a.id !== assignmentId);
    writeDb(db);
  },

  async postEventCrewToFinanceiro(input: {
    companyId: string;
    event: EventItem;
  }): Promise<{
    postedCount: number;
    totalPostedAmount: number;
    updatedAssignments: EventCrewAssignment[];
  }> {
    await delay();
    const db = readDb();
    const eventAssignments = db.assignments.filter(
      (a) => a.companyId === input.companyId && a.eventId === input.event.id
    );
    const eligible = computeConfirmedCrewPayroll(eventAssignments);

    if (eligible.length === 0) {
      return {
        postedCount: 0,
        totalPostedAmount: 0,
        updatedAssignments: db.assignments.filter((a) => a.companyId === input.companyId),
      };
    }

    const freelancerMap = new Map(db.freelancers.map((f) => [f.id, f]));
    let totalPostedAmount = 0;

    for (const asg of eligible) {
      const prof = freelancerMap.get(asg.freelancerId);
      const expense = await financeService.createExpense({
        companyId: input.companyId,
        description: `Diária ${asg.role} — ${prof?.name || 'Freelancer'} (${asg.arrivalTime})`,
        supplier: prof ? `${prof.name} (Pix: ${prof.pixKey || 'A confirmar'})` : 'Equipe Freelancer',
        category: 'EQUIPE',
        type: 'VARIAVEL_EVENTO',
        eventId: input.event.id,
        eventTitle: input.event.title,
        amount: asg.dailyRate,
        dueDate: input.event.date,
        status: 'PENDENTE',
      });

      const idx = db.assignments.findIndex((a) => a.id === asg.id);
      if (idx !== -1) {
        db.assignments[idx] = {
          ...db.assignments[idx],
          postedToFinance: true,
          financeExpenseId: expense.id,
        };
      }
      totalPostedAmount += asg.dailyRate;
    }

    writeDb(db);
    return {
      postedCount: eligible.length,
      totalPostedAmount: Math.round(totalPostedAmount * 100) / 100,
      updatedAssignments: db.assignments.filter((a) => a.companyId === input.companyId),
    };
  },
};
