import type { EventItem } from '../types';
import { computeConfirmedCrewPayroll } from '../modules/equipe/equipeEngine';
import type {
  CrewRole,
  EventCrewAssignment,
  FreelancerProfile,
  ShiftStatus,
} from '../modules/equipe/types';
import { financeService } from './financeService';

const STORAGE_KEY = 'metodo_bel_equipe_v1';

interface EquipeDb {
  freelancers: FreelancerProfile[];
  assignments: EventCrewAssignment[];
}

function seedCompanyEquipe(companyId: string): EquipeDb {
  const now = new Date().toISOString();
  const isModel2 = companyId.includes('-2');
  const isMentorSeed = companyId === 'comp-mentor-1' || companyId === 'comp-mentor-2';
  const isDemoSeed = companyId.startsWith('demo-');
  const firstEventId = isMentorSeed ? 'ev-1' : isDemoSeed ? 'demo-ev-1' : `${companyId}-ev-1`;
  const secondEventId = isMentorSeed ? 'ev-2' : isDemoSeed ? 'demo-ev-2' : `${companyId}-ev-2`;

  const freelancers: FreelancerProfile[] = [
    {
      id: `fr-${companyId}-1`,
      companyId,
      name: isModel2 ? 'Henrique Bastos' : 'Rodrigo Alencar',
      role: 'Maitre',
      whatsapp: '(11) 99123-4410',
      dailyRate: 380,
      pixKey: 'rodrigo.maitre@pix.com.br',
      rating: 5,
      notes: 'Liderança de salão e cronograma de jantar empratado.',
      createdAt: now,
    },
    {
      id: `fr-${companyId}-2`,
      companyId,
      name: 'Camila Ferreira',
      role: 'Garçom',
      whatsapp: '(11) 98451-2209',
      dailyRate: 220,
      pixKey: '11984512209',
      rating: 5,
      notes: 'Experiência em serviço franco-americano.',
      createdAt: now,
    },
    {
      id: `fr-${companyId}-3`,
      companyId,
      name: 'Marcos Vinícius Dias',
      role: 'Cozinheiro',
      whatsapp: '(11) 97234-8812',
      dailyRate: 340,
      pixKey: 'marcos.chef@pix.com.br',
      rating: 5,
      notes: 'Praça quente, carnes nobres e finalização.',
      createdAt: now,
    },
    {
      id: `fr-${companyId}-4`,
      companyId,
      name: 'Juliana Ribeiro',
      role: 'Bartender',
      whatsapp: '(11) 96331-7750',
      dailyRate: 300,
      pixKey: 'juliana.drinks@pix.com.br',
      rating: 4,
      notes: 'Coquetelaria clássica e drinks autorais.',
      createdAt: now,
    },
    {
      id: `fr-${companyId}-5`,
      companyId,
      name: 'Luciana Prado',
      role: 'Copeiro',
      whatsapp: '(11) 95510-3344',
      dailyRate: 195,
      pixKey: '11955103344',
      rating: 5,
      createdAt: now,
    },
  ];

  const assignments: EventCrewAssignment[] = [
    {
      id: `asg-${companyId}-1`,
      companyId,
      eventId: firstEventId,
      freelancerId: freelancers[0].id,
      role: 'Maitre',
      arrivalTime: '15:30',
      dailyRate: 380,
      status: 'CONFIRMADO',
      postedToFinance: false,
      createdAt: now,
    },
    {
      id: `asg-${companyId}-2`,
      companyId,
      eventId: firstEventId,
      freelancerId: freelancers[1].id,
      role: 'Garçom',
      arrivalTime: '16:30',
      dailyRate: 220,
      status: 'PRESENTE',
      postedToFinance: false,
      createdAt: now,
    },
    {
      id: `asg-${companyId}-3`,
      companyId,
      eventId: firstEventId,
      freelancerId: freelancers[2].id,
      role: 'Cozinheiro',
      arrivalTime: '14:30',
      dailyRate: 340,
      status: 'CONVIDADO',
      postedToFinance: false,
      createdAt: now,
    },
    {
      id: `asg-${companyId}-4`,
      companyId,
      eventId: secondEventId,
      freelancerId: freelancers[3].id,
      role: 'Bartender',
      arrivalTime: '17:00',
      dailyRate: 300,
      status: 'CONFIRMADO',
      postedToFinance: false,
      createdAt: now,
    },
  ];

  return { freelancers, assignments };
}

function readDb(): EquipeDb {
  try {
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

function ensureCompanySeeded(companyId: string): EquipeDb {
  const db = readDb();
  const hasCompany = db.freelancers.some((f) => f.companyId === companyId);
  if (!hasCompany) {
    const seeded = seedCompanyEquipe(companyId);
    db.freelancers = [...seeded.freelancers, ...db.freelancers];
    db.assignments = [...seeded.assignments, ...db.assignments];
    writeDb(db);
  }
  return db;
}

const delay = (ms = 35) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const equipeService = {
  async getCompanyEquipeData(companyId: string): Promise<{
    freelancers: FreelancerProfile[];
    assignments: EventCrewAssignment[];
  }> {
    await delay();
    const db = ensureCompanySeeded(companyId);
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
    const db = ensureCompanySeeded(companyId);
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
    const db = ensureCompanySeeded(input.companyId);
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
    const db = ensureCompanySeeded(input.companyId);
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
