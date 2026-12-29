export type EquipeTabId = 'escala' | 'freelancers';

export type CrewRole =
  | 'Garçom'
  | 'Copeiro'
  | 'Cozinheiro'
  | 'Bartender'
  | 'Recepcionista'
  | 'Segurança'
  | 'Maitre';

export type ShiftStatus = 'CONVIDADO' | 'CONFIRMADO' | 'PRESENTE' | 'FALTOU';

export interface FreelancerProfile {
  id: string;
  companyId: string;
  name: string;
  role: CrewRole;
  whatsapp: string;
  dailyRate: number;
  pixKey: string;
  rating: number;
  notes?: string;
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
  createdAt: string;
}

export interface EventCrewAssignment {
  id: string;
  companyId: string;
  eventId: string;
  freelancerId: string;
  role: CrewRole;
  arrivalTime: string;
  dailyRate: number;
  status: ShiftStatus;
  postedToFinance: boolean;
  financeExpenseId?: string;
  createdAt: string;
}
