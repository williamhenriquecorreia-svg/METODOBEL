import { BRAND_CONFIG } from '../config/brand';
import type {
  ActionPlanItem,
  AddonModuleId,
  Client,
  ClientAccount,
  Company,
  EventItem,
  MentorMeeting,
  MentorshipPlaybook,
  MentorshipTrackModule,
  ModuleDefinition,
  NotificationItem,
  SubscriptionState,
} from '../types';

export const MENTOR_PORTRAIT_URL =
  '/src/assets/images/mentor_executive_portrait_1796687053946.jpg';

export const LOGIN_BANNER_URL =
  '/src/assets/images/login_buffet_banquet_1796687050977.jpg';

export const ADDON_MODULE_IDS: AddonModuleId[] = [
  'financeiro',
  'juridico',
  'comercial',
  'operacional',
  'equipe',
  'acervo',
];

export const CORE_MODULES: ModuleDefinition[] = [
  {
    id: 'dashboard',
    name: 'Visão Geral',
    shortName: 'Visão Geral',
    category: 'CORE',
    tagline: 'Painel executivo consolidado da operação do buffet.',
    description: `Acompanhe faturamento mensal, calendário de próximos eventos, recebíveis e avanço na trilha da Mentoria ${BRAND_CONFIG.name} em tempo real.`,
    monthlyPrice: 0,
    outcomeMetric: 'Visão 360° da operação ativa em 10 segundos',
    benefits: [
      'Indicadores financeiros e operacionais vinculados à operação selecionada',
      'Agenda imediata dos próximos eventos e status de sinal',
      'Atalhos rápidos para ações de maior impacto no caixa',
    ],
    plannedTabs: [],
  },
  {
    id: 'clientes-eventos',
    name: 'Clientes & Eventos',
    shortName: 'Clientes & Eventos',
    category: 'CORE',
    tagline: 'Base compartilhada de contratantes e agenda de eventos da operação ativa.',
    description:
      'Cadastre clientes finais e eventos do seu buffet em um núcleo único que alimenta automaticamente os módulos Financeiro, Jurídico, Comercial e Operacional.',
    monthlyPrice: 0,
    outcomeMetric: 'Base única integrada sem retrabalho entre setores',
    benefits: [
      'Cadastro completo de clientes finais com WhatsApp e documento',
      'Agenda de eventos com local, convidados, valor estimado e status',
      'Isolamento automático por operação PF ou PJ selecionada no topo',
    ],
    plannedTabs: [],
  },
  {
    id: 'mentoria',
    name: `Mentoria ${BRAND_CONFIG.name}`,
    shortName: 'Mentoria',
    category: 'CORE',
    tagline: 'Aceleração executiva exclusiva para donos de buffet.',
    description:
      'Trilha estruturada de profissionalização com encontros ao vivo, plano de ação tático e acompanhamento direto de governança.',
    monthlyPrice: 0,
    outcomeMetric: 'Acompanhamento estruturado de margem e governança',
    benefits: [
      'Acompanhamento de evolução por pilares estratégicos',
      'Calendário de encontros ao vivo e hotseats financeiros',
      'Checklist interativo do plano de ação da sua operação',
    ],
    plannedTabs: [],
  },
  {
    id: 'empresas',
    name: 'Minhas Operações',
    shortName: 'Operações',
    category: 'CORE',
    tagline: 'Gestão multi-operação PF e múltiplos CNPJs em um único login.',
    description:
      'Cadastre perfis autônomos (CPF) e operações PJ (CNPJ), configure chaves Pix padrão, regimes tributários e alterne o contexto instantaneamente.',
    monthlyPrice: 0,
    outcomeMetric: 'Separação total de operações PF e PJ sem sair da conta',
    benefits: [
      'Cadastro ilimitado de operações PF e PJ sob o mesmo login',
      'Troca imediata de contexto pelo seletor da barra superior',
      'Controle de status ativo/inativo e dados fiscais padronizados',
    ],
    plannedTabs: [],
  },
];

export const ADDON_MODULES: ModuleDefinition[] = [
  {
    id: 'financeiro',
    name: 'Financeiro & Cobranças',
    shortName: 'Financeiro',
    category: 'ADDON',
    tagline: 'Recebíveis, Pix/Boletos automatizados, fluxo de caixa e lucro real por evento.',
    description:
      'Elimine planilhas soltas e saiba exatamente quanto cada casamento ou evento corporativo deixou de lucro líquido após custos diretos e impostos.',
    monthlyPrice: 149,
    outcomeMetric: 'Controle completo de recebíveis, despesas e DRE por evento',
    benefits: [
      'Emissão e conciliação automática de cobranças via Pix e Boleto',
      'DRE gerencial por evento com cálculo de margem de contribuição',
      'Previsibilidade de fluxo de caixa para os próximos 12 meses',
      'Alertas de vencimento e régua automatizada no WhatsApp',
    ],
    plannedTabs: [
      {
        id: 'fluxo',
        label: 'Fluxo de Caixa',
        description: 'Entradas, saídas previstas e saldo projetado por conta bancária.',
        deliverables: ['Extrato consolidado', 'Projeção de 90 dias', 'Conciliação bancária OFX'],
      },
      {
        id: 'cobrancas',
        label: 'Cobranças Pix & Boleto',
        description: 'Parcelamentos de contratos com régua automática de lembretes.',
        deliverables: ['QR Code Pix dinâmico', 'Baixa automática', 'Histórico de inadimplência'],
      },
      {
        id: 'lucro-evento',
        label: 'Lucro por Evento',
        description: 'Resultado líquido individual confrontando receita, insumos e equipe.',
        deliverables: ['Margem real vs. orçada', 'Rateio de custos fixos', 'Ranking de rentabilidade'],
      },
      {
        id: 'dre',
        label: 'DRE Gerencial',
        description: `Demonstrativo mensal pronto para análise na Mentoria ${BRAND_CONFIG.name}.`,
        deliverables: ['Regime de competência e caixa', 'Comparativo mensal', 'Exportação PDF/Excel'],
      },
    ],
  },
  {
    id: 'juridico',
    name: 'Jurídico & Contratos',
    shortName: 'Jurídico',
    category: 'ADDON',
    tagline: 'Gerador inteligente de contratos, aditivos de convidados e assinatura eletrônica.',
    description: `Blinde juridicamente seu buffet contra cancelamentos, reajustes de insumos e horas extras com minutas validadas pela ${BRAND_CONFIG.name}.`,
    monthlyPrice: 119,
    outcomeMetric: 'Contratos e aditivos emitidos e assinados digitalmente',
    benefits: [
      'Minutas atualizadas específicas para buffet social e corporativo',
      'Aditivos automáticos de acréscimo de convidados e cardápio',
      'Assinatura eletrônica com validade jurídica integrada',
      'Cofre digital vinculado automaticamente ao evento e cliente',
    ],
    plannedTabs: [
      {
        id: 'contratos',
        label: 'Contratos Ativos',
        description: 'Painel de minutas emitidas, pendentes de assinatura e vigentes.',
        deliverables: ['Status de assinatura em tempo real', 'Lembretes automáticos', 'Busca por evento'],
      },
      {
        id: 'aditivos',
        label: 'Aditivos & Alterações',
        description: 'Formalização rápida de convidados extras, bebidas e horários.',
        deliverables: ['Aditivo de convidados', 'Reajuste de cardápio', 'Integração financeira'],
      },
      {
        id: 'modelos',
        label: 'Biblioteca de Minutas',
        description: `Modelos jurídicos validados pela equipe ${BRAND_CONFIG.name} personalizáveis.`,
        deliverables: ['Casamento e debutante', 'Corporativo B2B', 'Locação de espaço'],
      },
    ],
  },
  {
    id: 'comercial',
    name: 'Comercial & CRM',
    shortName: 'Comercial',
    category: 'ADDON',
    tagline: 'Funil visual de eventos, degustações e orçamentos interativos de alta conversão.',
    description:
      'Transforme atendimentos de WhatsApp em propostas memoráveis com cálculo instantâneo por pessoa e acompanhamento de taxa de fechamento.',
    monthlyPrice: 129,
    outcomeMetric: 'Pipeline visual de leads, propostas e aprovações online',
    benefits: [
      'Pipeline visual por etapa: Lead, Proposta, Degustação e Fechamento',
      'Orçamentos interativos com link personalizado para noivos e eventos corporativos',
      'Agenda integrada de degustações e follow-ups comerciais',
      'Indicadores de ticket médio, origem de leads e motivos de perda',
    ],
    plannedTabs: [
      {
        id: 'funil',
        label: 'Funil de Eventos',
        description: 'Kanban comercial focado no ciclo de venda de eventos.',
        deliverables: ['Etapas configuráveis', 'Previsão de receita ponderada', 'Alertas de follow-up'],
      },
      {
        id: 'orcamentos',
        label: 'Orçamentos Interativos',
        description: 'Propostas digitais com seleção de cardápios e opcionais.',
        deliverables: ['Link compartilhável', 'Cálculo dinâmico por convidado', 'Aprovação online'],
      },
      {
        id: 'degustacoes',
        label: 'Agenda de Degustações',
        description: 'Controle de datas, cardápios servidos e feedback comercial.',
        deliverables: ['Confirmação via WhatsApp', 'Ficha de preferência', 'Taxa de conversão'],
      },
    ],
  },
  {
    id: 'operacional',
    name: 'Operacional & Compras',
    shortName: 'Operacional',
    category: 'ADDON',
    tagline: 'Fichas técnicas padronizadas, controle de CMV e lista de compras automática.',
    description:
      'Garanta padrão gastronômico e acabe com desperdícios gerando listas exatas de compras e ordem de produção conforme o número de convidados.',
    monthlyPrice: 139,
    outcomeMetric: 'Fichas técnicas e compras automatizadas por evento',
    benefits: [
      'Fichas técnicas de pratos e bebidas com fator de correção',
      'Cálculo automático de CMV atualizado pelo preço do fornecedor',
      'Geração da lista de compras consolidada para todos os eventos da semana',
      'Ordem de serviço de cozinha e checklist de embarque',
    ],
    plannedTabs: [
      {
        id: 'fichas',
        label: 'Fichas Técnicas',
        description: 'Receitas padronizadas com gramatura por convidado e custo unitário.',
        deliverables: ['Fator de cocção e perda', 'Custo atualizado por porção', 'Cardápios montados'],
      },
      {
        id: 'compras',
        label: 'Lista de Compras',
        description: 'Consolidação automática de insumos por fornecedor e data.',
        deliverables: ['Pedido por evento ou semana', 'Cotação rápida', 'Conferência de recebimento'],
      },
      {
        id: 'producao',
        label: 'Ordem de Produção',
        description: 'Cronograma de pré-preparo, transporte e serviço no salão.',
        deliverables: ['Checklist de cozinha', 'Mapa de horário do evento', 'Controle de sobras'],
      },
    ],
  },
  {
    id: 'equipe',
    name: 'Equipe & Freelancers',
    shortName: 'Equipe',
    category: 'ADDON',
    tagline: 'Escala de garçons, maitres e cozinha com gestão de diárias e pagamentos.',
    description:
      'Monte escalas sem conflito de agenda, controle check-in da equipe no local do evento e feche o lote de pagamentos via Pix em minutos.',
    monthlyPrice: 99,
    outcomeMetric: 'Escalas e diárias da equipe integradas ao financeiro',
    benefits: [
      'Banco de talentos categorizado por função (garçom, bar, cozinha, maitre)',
      'Escala por evento com confirmação de presença e uniformização',
      'Cálculo automático de diárias, horas extras e ajuda de custo',
      'Exportação de lote para pagamento via Pix vinculado ao evento',
    ],
    plannedTabs: [
      {
        id: 'escala',
        label: 'Escalas por Evento',
        description: 'Alocação inteligente de profissionais conforme o porte do evento.',
        deliverables: ['Dimensionamento por convidado', 'Confirmação de presença', 'Substituição rápida'],
      },
      {
        id: 'cadastro',
        label: 'Banco de Freelancers',
        description: 'Perfis completos com avaliação interna, documentação e chave Pix.',
        deliverables: ['Ranking de pontualidade', 'Especialidades', 'Histórico de eventos'],
      },
      {
        id: 'diarias',
        label: 'Fechamento & Diárias',
        description: 'Consolidação semanal de valores e aprovação financeira.',
        deliverables: ['Horas extras', 'Recibo digital', 'Integração com fluxo de caixa'],
      },
    ],
  },
  {
    id: 'acervo',
    name: 'Acervo & Estoque',
    shortName: 'Acervo',
    category: 'ADDON',
    tagline: 'Controle de louças, cristais, mobiliário, quebras e inventário patrimonial.',
    description:
      'Saiba exatamente o que sai e o que volta de cada evento, previna faltas em datas simultâneas e controle avarias e locações complementares.',
    monthlyPrice: 109,
    outcomeMetric: 'Visibilidade total de disponibilidade em eventos simultâneos',
    benefits: [
      'Catálogo patrimonial com fotos, quantidades e valor de reposição',
      'Reserva automática de louças e mobiliário por data de evento',
      'Checklist de carga, descarga e registro de quebras no retorno',
      'Alerta de sublocação quando a demanda supera o acervo próprio',
    ],
    plannedTabs: [
      {
        id: 'catalogo',
        label: 'Catálogo do Acervo',
        description: 'Inventário de louças, talheres, rechauds, toalhas e mobiliário.',
        deliverables: ['SKU e fotos', 'Custo de reposição', 'Status de conservação'],
      },
      {
        id: 'movimentacao',
        label: 'Saída & Retorno',
        description: 'Romaneio digital de expedição e conferência pós-evento.',
        deliverables: ['Checklist de embarque', 'Apuração de quebras', 'Cobrança de avarias'],
      },
      {
        id: 'disponibilidade',
        label: 'Agenda de Disponibilidade',
        description: 'Mapa de conflitos para múltiplos eventos no mesmo fim de semana.',
        deliverables: ['Saldo por data', 'Sugestão de locação', 'Histórico de uso'],
      },
    ],
  },
];

export const DEFAULT_SUBSCRIPTION: SubscriptionState = {
  planName: `Plano Aceleração ${BRAND_CONFIG.name}`,
  status: 'ATIVA',
  renewalDate: '',
  enabledAddons: {
    financeiro: false,
    juridico: false,
    comercial: false,
    operacional: false,
    equipe: false,
    acervo: false,
  },
};

export const SEED_MENTORSHIP_MODULES: MentorshipTrackModule[] = [
  {
    id: 'track-1',
    order: 'Módulo 01',
    title: 'Diagnóstico & Separação PF/PJ',
    summary: 'Organização tributária, contas bancárias separadas e definição de pró-labore.',
    lessonsCount: 6,
    durationLabel: '2h 40min',
    thresholdPercent: 15,
  },
  {
    id: 'track-2',
    order: 'Módulo 02',
    title: `Engenharia de Cardápio & CMV ${BRAND_CONFIG.name}`,
    summary: 'Fichas técnicas padronizadas e precificação por convidado com margem real.',
    lessonsCount: 8,
    durationLabel: '3h 55min',
    thresholdPercent: 40,
  },
  {
    id: 'track-3',
    order: 'Módulo 03',
    title: 'Blindagem Jurídica & Comercial High-Ticket',
    summary: 'Propostas em 3 níveis, ritual de degustação e contratos à prova de imprevistos.',
    lessonsCount: 7,
    durationLabel: '3h 20min',
    thresholdPercent: 70,
  },
  {
    id: 'track-4',
    order: 'Módulo 04',
    title: 'Escala Multi-Evento & Governança',
    summary: 'Liderança de maitre/chef, escala de freelancers e gestão de múltiplos CNPJs.',
    lessonsCount: 6,
    durationLabel: '2h 50min',
    thresholdPercent: 95,
  },
];

// Production workspaces start with zero pre-populated meetings, clients, companies, events, or notifications
export const SEED_MENTOR_MEETINGS: MentorMeeting[] = [];

export const SEED_ACTION_PLAN: ActionPlanItem[] = [
  {
    id: 'ap-1',
    pillar: 'Gestão & Margem',
    title: 'Separar conta bancária PF da conta PJ e cadastrar chave Pix oficial do buffet',
    dueLabel: 'Pendente',
    completed: false,
  },
  {
    id: 'ap-2',
    pillar: 'Gestão & Margem',
    title: 'Mapear custos fixos mensais e definir meta mínima de eventos por mês',
    dueLabel: 'Pendente',
    completed: false,
  },
  {
    id: 'ap-3',
    pillar: 'Comercial & Ticket',
    title: 'Reestruturar proposta comercial em 3 níveis (Essencial, Signature e Grand)',
    dueLabel: 'Pendente',
    completed: false,
  },
  {
    id: 'ap-4',
    pillar: 'Jurídico & Blindagem',
    title: 'Atualizar cláusula de reajuste de insumos e política de remarcação',
    dueLabel: 'Pendente',
    completed: false,
  },
  {
    id: 'ap-5',
    pillar: 'Operação & Escala',
    title: 'Padronizar fichas técnicas dos 10 pratos mais vendidos do cardápio',
    dueLabel: 'Pendente',
    completed: false,
  },
  {
    id: 'ap-6',
    pillar: 'Comercial & Ticket',
    title: 'Implantar ritual de degustação com fechamento em até 48h',
    dueLabel: 'Pendente',
    completed: false,
  },
];

export const SEED_MENTORSHIP_PLAYBOOKS: MentorshipPlaybook[] = [
  {
    id: 'pb-1',
    pillar: 'Gestão & Margem',
    title: 'Playbook CMV Alvo 26% & Ficha Técnica Padrão',
    summary: 'Passo a passo para mapear proteínas, perdas de preparo e margem real por convidado.',
    formatLabel: 'Guia Prático + Checklist',
  },
  {
    id: 'pb-2',
    pillar: 'Comercial & Ticket',
    title: 'Roteiro de Degustação de Alto Ticket (Fechamento 48h)',
    summary: 'Script de condução da degustação com ancoragem em 3 pacotes e gatilhos de decisão.',
    formatLabel: 'Script Comercial',
  },
  {
    id: 'pb-3',
    pillar: 'Jurídico & Blindagem',
    title: 'Manual de Cláusulas Anti-Prejuízo para Buffets',
    summary: 'Regras de remarcação, reajuste de insumos acima de 90 dias e avarias de louças.',
    formatLabel: 'Minuta Comentada',
  },
  {
    id: 'pb-4',
    pillar: 'Operação & Escala',
    title: 'Checklist de Escala de Freelancers & Romaneio de Acervo',
    summary: 'Proporção ideal de garçons por convidado, horários de chegada e conferência de retorno.',
    formatLabel: 'SOP Operacional',
  },
];

export const SEED_CLIENTS: ClientAccount[] = [];
export const SEED_MENTOR_COMPANIES: Company[] = [];
export const SEED_FINAL_CLIENTS: Client[] = [];
export const SEED_EVENTS: EventItem[] = [];
export const SEED_NOTIFICATIONS: NotificationItem[] = [];
