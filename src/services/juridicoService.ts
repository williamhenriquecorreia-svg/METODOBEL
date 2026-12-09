import { BRAND_CONFIG } from '../config/brand';
import {
  buildAddendumBody,
  computeDeterministicHashHex,
} from '../modules/juridico/contractEngine';
import type {
  AddendumCategory,
  ContractAddendum,
  ContractStatus,
  ContractTemplate,
  LegalContract,
  PublicSignableDocument,
  SignatureCertificate,
  TemplateCategory,
} from '../modules/juridico/types';
import { signatureProvider } from './signatureProvider';
import { apiClient, isCloudflareApiConfigured } from './apiClient';

const JURIDICO_STORAGE_KEY = 'metodo_bel_juridico_state_v1';

interface PersistedJuridicoDatabase {
  templates: ContractTemplate[];
  contracts: LegalContract[];
  addenda: ContractAddendum[];
  seededCompanyIds?: string[];
}

// Clean SVG data URI representing a handwritten signature for the pre-seeded signed demo contract
const SEED_HANDWRITTEN_SIGNATURE_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 110" width="360" height="110"><path d="M26 78 C38 28, 52 22, 56 72 C60 44, 78 36, 84 68 C90 48, 106 46, 112 66 C124 62, 136 46, 148 56 C158 64, 174 34, 186 64 C198 48, 214 50, 224 66 C236 52, 256 44, 272 62 C288 54, 308 48, 330 56" fill="none" stroke="#0f172a" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M36 88 Q 168 74, 318 82" fill="none" stroke="#334155" stroke-width="1.4" stroke-linecap="round" opacity="0.7"/></svg>`
  );

export const SYSTEM_CONTRACT_TEMPLATES: ContractTemplate[] = [
  {
    id: 'tpl-buffet-eventos',
    companyId: null,
    title: 'Contrato de Prestação de Serviços de Buffet e Eventos',
    category: 'BUFFET_EVENTOS',
    description:
      `Minuta blindada ${BRAND_CONFIG.name} cobrindo cardápio, número mínimo de convidados, reajuste de insumos, horas extras, cancelamento e no-show.`,
    isSystemDefault: true,
    updatedAt: '2026-11-15T10:00:00Z',
    body: `CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE BUFFET E GASTRONOMIA PARA EVENTOS

Pelo presente instrumento particular de prestação de serviços gastronômicos, de um lado:

CONTRATADA: {{empresa_razao}}, inscrita no CPF/CNPJ sob nº {{empresa_cnpj_cpf}}, doravante denominada simplesmente CONTRATADA;

E, de outro lado:

CONTRATANTE: {{cliente_nome}}, inscrito(a) no CPF/CNPJ sob nº {{cliente_documento}}, doravante denominado(a) simplesmente CONTRATANTE.

As partes ajustam e celebram o presente contrato, regido pelas cláusulas e condições seguintes:

CLÁUSULA 1ª — DO OBJETO E DADOS DO EVENTO
A CONTRATADA obriga-se a prestar serviços especializados de buffet, gastronomia, equipe de salão, cozinha e logística operacional para o evento denominado "{{evento_nome}}", a realizar-se no dia {{evento_data}}, no endereço/local {{evento_local}}, dimensionado inicialmente para {{evento_convidados}}.

CLÁUSULA 2ª — DO VALOR E CONDIÇÕES DE PAGAMENTO
Pelos serviços contratados, o CONTRATANTE pagará à CONTRATADA o valor total de {{valor_total}}, conforme o cronograma financeiro oficial abaixo:
{{resumo_parcelas}}

Parágrafo Primeiro: O atraso no pagamento de qualquer parcela sujeitará o CONTRATANTE à multa moratória de 2% (dois por cento), juros de 1% (um por cento) ao mês pro rata die e correção monetária.
Parágrafo Segundo: A quitação integral do contrato deverá ocorrer impreterivelmente até 07 (sete) dias corridos antes da data do evento, sob pena de suspensão da mobilização de insumos e equipe sem restituição do sinal.

CLÁUSULA 3ª — DA CONTAGEM DE CONVIDADOS E EXCEDENTES
O número de convidados contratado ({{evento_convidados}}) constitui o mínimo garantido para faturamento, não cabendo abatimento em caso de comparecimento inferior.
Parágrafo Único: Acréscimos de convidados deverão ser formalizados por Termo Aditivo até 15 (quinze) dias antes do evento. Convidados excedentes apurados no dia do evento serão cobrados na proporção de 120% do valor por pessoa vigente, com liquidação imediata via Pix.

CLÁUSULA 4ª — DA DURAÇÃO E HORAS EXTRAS
O serviço de buffet terá duração padrão de 05 (cinco) horas de evento efetivo, acrescidas de montagem e desmontagem. A eventual prorrogação dependerá de disponibilidade da equipe e incidirá acréscimo equivalente a 12% do valor contratual por hora adicional ou fração, formalizado via Termo Aditivo.

CLÁUSULA 5ª — DO REAJUSTE E FORÇA MAIOR
Para eventos agendados com antecedência superior a 12 (doze) meses, os saldos pendentes serão corrigidos anualmente pela variação positiva do IPCA/IBGE. Em casos comprovados de caso fortuito ou força maior, as partes buscarão reagendamento de data em comum acordo mediante disponibilidade de agenda.

CLÁUSULA 6ª — DA RESCISÃO E MULTA CONTRATUAL
Em caso de desistência imotivada pelo CONTRATANTE: (a) até 90 dias antes do evento, retenção de 30% do valor total a título de reserva de data e custos administrativos; (b) entre 89 e 30 dias antes, retenção de 50%; (c) com menos de 30 dias, retenção de 80% em razão da compra de insumos e bloqueio integral de agenda e equipe.

CLÁUSULA 7ª — DO FORO E VALIDADE ELETRÔNICA
As partes reconhecem expressamente a validade jurídica da assinatura eletrônica deste instrumento nos termos da MP nº 2.200-2/2001 e da Lei nº 14.063/2020, elegendo o foro da comarca sede da CONTRATADA para dirimir eventuais controvérsias.

Emitido eletronicamente em {{data_atual}}.`,
  },
  {
    id: 'tpl-locacao-espaco',
    companyId: null,
    title: 'Contrato de Locação de Espaço e Infraestrutura',
    category: 'LOCACAO_ESPACO',
    description:
      'Termo para cessão de salão, cozinha de apoio, gerador, mobiliário, limites sonoros, vistoria de entrega e caução contra avarias.',
    isSystemDefault: true,
    updatedAt: '2026-11-15T10:00:00Z',
    body: `CONTRATO PARTICULAR DE LOCAÇÃO DE ESPAÇO E INFRAESTRUTURA PARA EVENTOS

LOCADORA: {{empresa_razao}}, inscrita no CPF/CNPJ sob nº {{empresa_cnpj_cpf}}.
LOCATÁRIO(A): {{cliente_nome}}, inscrito(a) no CPF/CNPJ sob nº {{cliente_documento}}.

CLÁUSULA 1ª — DO OBJETO E FINALIDADE
A LOCADORA cede ao LOCATÁRIO, em caráter temporário e exclusivo para a realização do evento "{{evento_nome}}", agendado para o dia {{evento_data}}, o espaço situado em {{evento_local}}, com capacidade aprovada para até {{evento_convidados}}, incluindo infraestrutura básica de iluminação, sanitários, climatização e copa de apoio.

CLÁUSULA 2ª — DO PREÇO E FORMA DE PAGAMENTO
O investimento total pela locação e uso da infraestrutura é de {{valor_total}}, a ser liquidado conforme detalhamento abaixo:
{{resumo_parcelas}}

CLÁUSULA 3ª — DOS HORÁRIOS DE MONTAGEM, EVENTO E DESMONTAGEM
A liberação do espaço para fornecedores credenciados ocorrerá com 06 (seis) horas de antecedência, devendo a desmontagem e retirada completa de materiais de terceiros encerrar-se em até 02 (duas) horas após o término oficial do evento.

CLÁUSULA 4ª — DA CONSERVAÇÃO, VISTORIA E AVARIAS
O LOCATÁRIO assume integral responsabilidade civil por danos causados ao imóvel, paisagismo, equipamentos elétricos, louças e mobiliário por seus convidados ou fornecedores contratados diretamente. Eventuais reparos ou reposições serão apurados em termo de vistoria e cobrados em até 48 (quarenta e oito) horas após o evento.

CLÁUSULA 5ª — DAS NORMAS SONORAS, SEGURANÇA E ECAD
O LOCATÁRIO compromete-se a respeitar integralmente os limites de decibéis previstos na legislação municipal, bem como responsabiliza-se pelo recolhimento de taxas de direitos autorais (ECAD) quando houver música mecânica ou ao vivo contratada por terceiros.

CLÁUSULA 6ª — DA VALIDADE DIGITAL E FORO
As partes aceitam a assinatura eletrônica como meio pleno de comprovação de autoria e integridade deste instrumento (MP 2.200-2/2001 e Lei 14.063/2020).

Data de emissão: {{data_atual}}.`,
  },
  {
    id: 'tpl-freelancer-eventual',
    companyId: null,
    title: 'Termo de Prestação de Serviço Eventual (Freelancer sem Vínculo Empregatício)',
    category: 'FREELANCER',
    description:
      'Blindagem trabalhista para contratação autônoma e eventual de garçons, maitres, copeiros, bartenders e auxiliares de cozinha por evento.',
    isSystemDefault: true,
    updatedAt: '2026-11-15T10:00:00Z',
    body: `TERMO DE PRESTAÇÃO DE SERVIÇO AUTÔNOMO E EVENTUAL SEM VÍNCULO EMPREGATÍCIO

CONTRATANTE (BUFFET): {{empresa_razao}}, inscrita no CPF/CNPJ sob nº {{empresa_cnpj_cpf}}.
PRESTADOR(A) AUTÔNOMO(A): {{cliente_nome}}, inscrito(a) no CPF/CNPJ sob nº {{cliente_documento}}.

CLÁUSULA 1ª — DA NATUREZA EVENTUAL E AUSÊNCIA DE VÍNCULO
O(A) PRESTADOR(A) atuará com total autonomia técnica e sem exclusividade na execução de serviços eventuais de apoio operacional/gastronômico exclusivamente durante o evento "{{evento_nome}}", marcado para {{evento_data}}, no local {{evento_local}} (porte estimado: {{evento_convidados}}).

Parágrafo Único: As partes declaram expressamente a inexistência de vínculo empregatício, subordinação jurídica, habitualidade ou pessoalidade rígida nos termos dos arts. 442-B da CLT e 593 do Código Civil, podendo o(a) PRESTADOR(A) prestar serviços simultaneamente a quaisquer outras empresas ou clientes.

CLÁUSULA 2ª — DOS HONORÁRIOS E PAGAMENTO POR DIÁRIA
Pelos serviços prestados no referido evento, a CONTRATANTE pagará ao(à) PRESTADOR(A) a remuneração ajustada de {{valor_total}}, conforme cronograma de repasse:
{{resumo_parcelas}}

CLÁUSULA 3ª — DAS BOAS PRÁTICAS SANITÁRIAS E CONDUTA
O(A) PRESTADOR(A) compromete-se a observar rigorosamente as normas da Vigilância Sanitária (ANVISA), apresentação pessoal compatível com eventos de alto padrão, sigilo sobre dados de contratantes e preservação dos utensílios disponibilizados no local.

CLÁUSULA 4ª — DA CONFIDENCIALIDADE E PROPRIEDADE INTELECTUAL
É vedada a captação ou divulgação de imagens dos convidados sem autorização prévia, bem como o compartilhamento de fichas técnicas, listas de clientes e procedimentos internos da CONTRATANTE.

CLÁUSULA 5ª — DA ASSINATURA ELETRÔNICA
Firmado eletronicamente em {{data_atual}}, com plena eficácia probatória entre as partes.`,
  },
  {
    id: 'tpl-distrato-reagendamento',
    companyId: null,
    title: 'Termo de Distrato, Reagendamento e Multa Contratual',
    category: 'DISTRATO_REAGENDAMENTO',
    description:
      'Instrumento seguro para formalizar cancelamento amigável, retenção de multa, aproveitamento de crédito ou transferência de data com quitação mútua.',
    isSystemDefault: true,
    updatedAt: '2026-11-15T10:00:00Z',
    body: `TERMO DE DISTRATO, REAGENDAMENTO E QUITAÇÃO CONTRATUAL

CONTRATADA: {{empresa_razao}}, inscrita no CPF/CNPJ sob nº {{empresa_cnpj_cpf}}.
CONTRATANTE: {{cliente_nome}}, inscrito(a) no CPF/CNPJ sob nº {{cliente_documento}}.

CLÁUSULA 1ª — DO INSTRUMENTO ORIGINÁRIO
O presente termo tem por finalidade encerrar ou repactuar formalmente as obrigações assumidas para o evento "{{evento_nome}}", originalmente previsto para {{evento_data}}, em {{evento_local}}, para {{evento_convidados}}, com valor global referencial de {{valor_total}}.

CLÁUSULA 2ª — DO ACERTO FINANCEIRO, MULTA E CRÉDITO
Em conformidade com a política de cancelamento e custos já mobilizados pela CONTRATADA, as partes ajustam o fechamento financeiro conforme abaixo discriminado:
{{resumo_parcelas}}

Parágrafo Primeiro: Em caso de opção por reagendamento, o crédito líquido apurado poderá ser utilizado em nova data no prazo máximo de 12 (doze) meses, sujeito à disponibilidade de agenda e eventual atualização de tabela de insumos.
Parágrafo Segundo: Em caso de distrato definitivo, eventual saldo remanescente a restituir ou a complementar será liquidado em até 15 (quinze) dias úteis após a assinatura deste termo.

CLÁUSULA 3ª — DA QUITAÇÃO AMPLA, GERAL E IRREVOGÁVEL
Cumpridas as condições financeiras previstas na Cláusula 2ª, as partes outorgam-se reciprocamente a mais ampla, rasa, geral e irrevogável quitação de todos os direitos e obrigações decorrentes do contrato original, nada mais tendo a reclamar em juízo ou fora dele, a qualquer título.

CLÁUSULA 4ª — DA VALIDADE JURÍDICA ELETRÔNICA
As partes validam a formalização eletrônica deste termo nos moldes da MP 2.200-2/2001 e Lei 14.063/2020.

Firmado em {{data_atual}}.`,
  },
];

function createSeededDatabase(): PersistedJuridicoDatabase {
  const marinaBody = SYSTEM_CONTRACT_TEMPLATES[0].body
    .split('{{empresa_razao}}').join('Casa Imperial Eventos e Gastronomia Ltda')
    .split('{{empresa_cnpj_cpf}}').join('11.222.333/0001-81')
    .split('{{cliente_nome}}').join('Marina Vasconcelos & Lucas')
    .split('{{cliente_documento}}').join('529.982.247-25')
    .split('{{evento_nome}}').join('Casamento Marina & Lucas')
    .split('{{evento_data}}').join('14/12/2026')
    .split('{{evento_local}}').join('Espaço Villa Jardins · São Paulo/SP')
    .split('{{evento_convidados}}').join('220 convidados')
    .split('{{valor_total}}').join('R$ 48.600,00')
    .split('{{resumo_parcelas}}').join(
      'Plano financeiro composto por 3 parcelas totalizando R$ 48.600,00:\n' +
        '1) Sinal 30% · Casamento Marina & Lucas: R$ 14.580,00 — vencimento em 15/08/2026 via Pix (Quitada);\n' +
        '2) Parcela 2/3 · Casamento Marina & Lucas: R$ 17.010,00 — vencimento em 14/11/2026 via Cartão (Quitada);\n' +
        '3) Quitação Final · Casamento Marina & Lucas: R$ 17.010,00 — vencimento em 05/12/2026 via Pix (Quitada).'
    )
    .split('{{data_atual}}').join('10/08/2026');

  const verticeBody = SYSTEM_CONTRACT_TEMPLATES[0].body
    .split('{{empresa_razao}}').join('Casa Imperial Eventos e Gastronomia Ltda')
    .split('{{empresa_cnpj_cpf}}').join('11.222.333/0001-81')
    .split('{{cliente_nome}}').join('Grupo Vértice Logística S/A')
    .split('{{cliente_documento}}').join('11.222.333/0001-81')
    .split('{{evento_nome}}').join('Confraternização Executiva Vértice')
    .split('{{evento_data}}').join('18/12/2026')
    .split('{{evento_local}}').join('Rooftop Faria Lima · São Paulo/SP')
    .split('{{evento_convidados}}').join('160 convidados')
    .split('{{valor_total}}').join('R$ 31.400,00')
    .split('{{resumo_parcelas}}').join(
      'Plano financeiro composto por 2 parcelas totalizando R$ 31.400,00:\n' +
        '1) Sinal 50% · Confraternização Vértice: R$ 15.700,00 — vencimento em 18/10/2026 via Pix (Quitada);\n' +
        '2) Parcela Final · Confraternização Vértice: R$ 15.700,00 — vencimento em 12/12/2026 via Boleto (A vencer).'
    )
    .split('{{data_atual}}').join('05/12/2026');

  const med48Body = SYSTEM_CONTRACT_TEMPLATES[1].body
    .split('{{empresa_razao}}').join('Casa Imperial Eventos e Gastronomia Ltda')
    .split('{{empresa_cnpj_cpf}}').join('11.222.333/0001-81')
    .split('{{cliente_nome}}').join('Comissão Medicina Turma 48')
    .split('{{cliente_documento}}').join('A informar no ato da assinatura')
    .split('{{evento_nome}}').join('Baile de Gala Medicina Turma 48')
    .split('{{evento_data}}').join('22/12/2026')
    .split('{{evento_local}}').join('Palácio das Convenções · São Paulo/SP')
    .split('{{evento_convidados}}').join('320 convidados')
    .split('{{valor_total}}').join('R$ 64.800,00')
    .split('{{resumo_parcelas}}').join(
      'Plano financeiro composto por 3 parcelas totalizando R$ 64.800,00:\n' +
        '1) Reserva de Data · Gala Med48: R$ 24.200,00 — vencimento em 20/09/2026 via Boleto (Quitada);\n' +
        '2) Parcela 2/3 · Baile de Gala Med48: R$ 20.300,00 — vencimento em 28/11/2026 via Boleto (Vencida);\n' +
        '3) Parcela Final · Baile de Gala Med48: R$ 20.300,00 — vencimento em 19/12/2026 via Boleto (A vencer).'
    )
    .split('{{data_atual}}').join('06/12/2026');

  const helenaBody = SYSTEM_CONTRACT_TEMPLATES[0].body
    .split('{{empresa_razao}}').join('Beatriz Linhares')
    .split('{{empresa_cnpj_cpf}}').join('529.982.247-25')
    .split('{{cliente_nome}}').join('Helena & Jorge Andrade')
    .split('{{cliente_documento}}').join('A informar no ato da assinatura')
    .split('{{evento_nome}}').join('Bodas de Prata Helena & Jorge')
    .split('{{evento_data}}').join('16/12/2026')
    .split('{{evento_local}}').join('Residência Gramado · Campinas/SP')
    .split('{{evento_convidados}}').join('65 convidados')
    .split('{{valor_total}}').join('R$ 16.800,00')
    .split('{{resumo_parcelas}}').join(
      'Plano financeiro composto por 2 parcelas totalizando R$ 16.800,00:\n' +
        '1) Sinal 50% · Bodas de Prata: R$ 8.400,00 — vencimento em 15/11/2026 via Pix (Quitada);\n' +
        '2) Quitação · Bodas de Prata: R$ 8.400,00 — vencimento em 14/12/2026 via Pix (A vencer).'
    )
    .split('{{data_atual}}').join('20/11/2026');

  const marinaHash = computeDeterministicHashHex(
    `ENV-BEL-MARINA2026|CTR-2026-001|Marina Vasconcelos|529.982.247-25|2026-08-11T14:22:18.000Z|${marinaBody}`
  );

  const contracts: LegalContract[] = [
    {
      id: 'ctr-seed-1',
      companyId: 'comp-mentor-1',
      companyDisplayName: 'Casa Imperial Buffet (Modelo)',
      companyLegalName: 'Casa Imperial Eventos e Gastronomia Ltda',
      companyDocument: '11.222.333/0001-81',
      companyCityState: 'São Paulo/SP',
      code: 'CTR-2026-001',
      templateId: 'tpl-buffet-eventos',
      templateTitle: 'Contrato de Prestação de Serviços de Buffet e Eventos',
      clientId: 'fc-1',
      clientName: 'Marina Vasconcelos & Lucas',
      clientDocument: '529.982.247-25',
      clientEmail: 'marina.vasconcelos@email.com',
      clientWhatsapp: '(11) 98211-4409',
      eventId: 'ev-1',
      eventTitle: 'Casamento Marina & Lucas',
      eventDate: '2026-12-14',
      eventVenue: 'Espaço Villa Jardins · São Paulo/SP',
      eventGuests: 220,
      totalValue: 48600,
      paymentSummary: '3 parcelas vinculadas (R$ 48.600,00)',
      title: 'Contrato de Buffet · Casamento Marina & Lucas',
      body: marinaBody,
      status: 'ASSINADO',
      signatureToken: 'bel-marina-2026',
      providerDocumentId: 'ENV-BEL-MARINA2026',
      createdAt: '2026-08-10T10:15:00Z',
      updatedAt: '2026-08-11T14:22:18Z',
      sentAt: '2026-08-10T11:00:00Z',
      signatureCertificate: {
        signerName: 'Marina Vasconcelos',
        signerCpf: '529.982.247-25',
        signedAt: '2026-08-11T14:22:18.000Z',
        sha256Hash: marinaHash,
        signatureImageBase64: SEED_HANDWRITTEN_SIGNATURE_SVG,
        acceptedTerms: true,
        providerName: 'SANDBOX_BEL',
        providerDocumentId: 'ENV-BEL-MARINA2026',
        userAgentSummary: `Mobile Safari · Assinatura Eletrônica ${BRAND_CONFIG.name}`,
      },
    },
    {
      id: 'ctr-seed-2',
      companyId: 'comp-mentor-1',
      companyDisplayName: 'Casa Imperial Buffet (Modelo)',
      companyLegalName: 'Casa Imperial Eventos e Gastronomia Ltda',
      companyDocument: '11.222.333/0001-81',
      companyCityState: 'São Paulo/SP',
      code: 'CTR-2026-002',
      templateId: 'tpl-buffet-eventos',
      templateTitle: 'Contrato de Prestação de Serviços de Buffet e Eventos',
      clientId: 'fc-2',
      clientName: 'Grupo Vértice Logística S/A',
      clientDocument: '11.222.333/0001-81',
      clientEmail: 'eventos@verticelogistica.com.br',
      clientWhatsapp: '(11) 97430-8821',
      eventId: 'ev-2',
      eventTitle: 'Confraternização Executiva Vértice',
      eventDate: '2026-12-18',
      eventVenue: 'Rooftop Faria Lima · São Paulo/SP',
      eventGuests: 160,
      totalValue: 31400,
      paymentSummary: '2 parcelas vinculadas (R$ 31.400,00)',
      title: 'Contrato Corporativo · Confraternização Executiva Vértice',
      body: verticeBody,
      status: 'AGUARDANDO_ASSINATURA',
      signatureToken: 'bel-vertice-2026',
      providerDocumentId: 'ENV-BEL-VERTICE2026',
      createdAt: '2026-12-05T09:30:00Z',
      updatedAt: '2026-12-05T09:45:00Z',
      sentAt: '2026-12-05T09:45:00Z',
    },
    {
      id: 'ctr-seed-3',
      companyId: 'comp-mentor-1',
      companyDisplayName: 'Casa Imperial Buffet (Modelo)',
      companyLegalName: 'Casa Imperial Eventos e Gastronomia Ltda',
      companyDocument: '11.222.333/0001-81',
      companyCityState: 'São Paulo/SP',
      code: 'CTR-2026-003',
      templateId: 'tpl-locacao-espaco',
      templateTitle: 'Contrato de Locação de Espaço e Infraestrutura',
      clientId: 'fc-3',
      clientName: 'Comissão Medicina Turma 48',
      clientDocument: 'A informar no ato da assinatura',
      clientEmail: 'financeiro@med48formatura.org.br',
      clientWhatsapp: '(11) 99104-5532',
      eventId: 'ev-3',
      eventTitle: 'Baile de Gala Medicina Turma 48',
      eventDate: '2026-12-22',
      eventVenue: 'Palácio das Convenções · São Paulo/SP',
      eventGuests: 320,
      totalValue: 64800,
      paymentSummary: '3 parcelas vinculadas (R$ 64.800,00)',
      title: 'Minuta Espaço & Buffet · Baile de Gala Medicina Turma 48',
      body: med48Body,
      status: 'RASCUNHO',
      signatureToken: 'bel-med48-2026',
      createdAt: '2026-12-06T15:10:00Z',
      updatedAt: '2026-12-06T15:10:00Z',
    },
    // Isolated contract for Company 2 (PF — Linhares Private Dining)
    {
      id: 'ctr-seed-4',
      companyId: 'comp-mentor-2',
      companyDisplayName: 'Linhares Private Dining (PF)',
      companyLegalName: 'Beatriz Linhares',
      companyDocument: '529.982.247-25',
      companyCityState: 'Campinas/SP',
      code: 'CTR-2026-101',
      templateId: 'tpl-buffet-eventos',
      templateTitle: 'Contrato de Prestação de Serviços de Buffet e Eventos',
      clientId: 'fc-4',
      clientName: 'Helena & Jorge Andrade',
      clientDocument: 'A informar no ato da assinatura',
      clientEmail: 'helena.andrade@email.com',
      clientWhatsapp: '(19) 99812-3310',
      eventId: 'ev-5',
      eventTitle: 'Bodas de Prata Helena & Jorge',
      eventDate: '2026-12-16',
      eventVenue: 'Residência Gramado · Campinas/SP',
      eventGuests: 65,
      totalValue: 16800,
      paymentSummary: '2 parcelas vinculadas (R$ 16.800,00)',
      title: 'Contrato Private Dining · Bodas de Prata Helena & Jorge',
      body: helenaBody,
      status: 'AGUARDANDO_ASSINATURA',
      signatureToken: 'bel-helena-2026',
      providerDocumentId: 'ENV-BEL-HELENA2026',
      createdAt: '2026-11-20T14:00:00Z',
      updatedAt: '2026-11-20T14:00:00Z',
      sentAt: '2026-11-20T14:00:00Z',
    },
  ];

  const seedAddendumBody = buildAddendumBody({
    addendumNumber: 1,
    contractCode: 'CTR-2026-001',
    contractTitle: 'Contrato de Buffet · Casamento Marina & Lucas',
    companyLegalName: 'Casa Imperial Eventos e Gastronomia Ltda',
    companyDocument: '11.222.333/0001-81',
    companyCityState: 'São Paulo/SP',
    clientName: 'Marina Vasconcelos & Lucas',
    clientDocument: '529.982.247-25',
    eventTitle: 'Casamento Marina & Lucas',
    eventDate: '2026-12-14',
    eventVenue: 'Espaço Villa Jardins · São Paulo/SP',
    category: 'ILHA_OPEN_BAR',
    description:
      'Inclusão de Ilha Gastronômica de Risotos Artesanais ao vivo (3 sabores) e estação de drinks autorais durante 4 horas de recepção.',
    additionalValue: 6800,
    currentDateIso: '2026-11-28',
  });

  const addenda: ContractAddendum[] = [
    {
      id: 'add-seed-1',
      companyId: 'comp-mentor-1',
      companyDisplayName: 'Casa Imperial Buffet (Modelo)',
      companyLegalName: 'Casa Imperial Eventos e Gastronomia Ltda',
      companyDocument: '11.222.333/0001-81',
      companyCityState: 'São Paulo/SP',
      contractId: 'ctr-seed-1',
      contractCode: 'CTR-2026-001',
      contractTitle: 'Contrato de Buffet · Casamento Marina & Lucas',
      clientId: 'fc-1',
      clientName: 'Marina Vasconcelos & Lucas',
      clientDocument: '529.982.247-25',
      clientWhatsapp: '(11) 98211-4409',
      eventId: 'ev-1',
      eventTitle: 'Casamento Marina & Lucas',
      eventDate: '2026-12-14',
      eventVenue: 'Espaço Villa Jardins · São Paulo/SP',
      number: 1,
      title: 'Inclusão de Ilha de Risotos & Bar Autoral',
      category: 'ILHA_OPEN_BAR',
      description:
        'Inclusão de Ilha Gastronômica de Risotos Artesanais ao vivo (3 sabores) e estação de drinks autorais durante 4 horas de recepção.',
      additionalValue: 6800,
      body: seedAddendumBody,
      status: 'AGUARDANDO_ASSINATURA',
      signatureToken: 'bel-aditivo-marina-01',
      providerDocumentId: 'ENV-BEL-ADD01',
      createdAt: '2026-11-28T16:10:00Z',
    },
  ];

  return {
    templates: SYSTEM_CONTRACT_TEMPLATES.map((t) => ({ ...t })),
    contracts,
    addenda,
    seededCompanyIds: ['comp-mentor-1', 'comp-mentor-2'],
  };
}

function readDb(): PersistedJuridicoDatabase {
  try {
    const raw = window.localStorage.getItem(JURIDICO_STORAGE_KEY);
    if (!raw) {
      const seeded = createSeededDatabase();
      window.localStorage.setItem(JURIDICO_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw) as PersistedJuridicoDatabase;
    if (
      !parsed ||
      !Array.isArray(parsed.templates) ||
      !Array.isArray(parsed.contracts) ||
      !Array.isArray(parsed.addenda)
    ) {
      const seeded = createSeededDatabase();
      window.localStorage.setItem(JURIDICO_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return parsed;
  } catch {
    return createSeededDatabase();
  }
}

function writeDb(db: PersistedJuridicoDatabase): void {
  try {
    window.localStorage.setItem(JURIDICO_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota errors
  }
}

const delay = (ms = 35) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function generateNextContractCode(existing: LegalContract[]): string {
  const year = 2026;
  const nextNumber = existing.length + 1;
  return `CTR-${year}-${String(nextNumber).padStart(3, '0')}`;
}

function ensureCompanyLegalSeeded(db: PersistedJuridicoDatabase, companyId: string): PersistedJuridicoDatabase {
  const seeded = new Set(db.seededCompanyIds || ['comp-mentor-1', 'comp-mentor-2']);
  const hasContracts = db.contracts.some((c) => c.companyId === companyId);

  if (!seeded.has(companyId) && !hasContracts) {
    const base = createSeededDatabase();
    const clonedContracts = base.contracts
      .filter((c) => c.companyId === 'comp-mentor-1')
      .map((c) => ({
        ...c,
        id: `${companyId}-${c.id}`,
        companyId,
        clientId: `${companyId}-${c.clientId}`,
        eventId: `${companyId}-${c.eventId}`,
        signatureToken: `${companyId}-${c.signatureToken}`,
        providerDocumentId: c.providerDocumentId ? `${c.providerDocumentId}-${companyId.slice(-4)}` : undefined,
      }));
    const clonedAddenda = base.addenda
      .filter((a) => a.companyId === 'comp-mentor-1')
      .map((a) => ({
        ...a,
        id: `${companyId}-${a.id}`,
        companyId,
        contractId: `${companyId}-${a.contractId}`,
        clientId: `${companyId}-${a.clientId}`,
        eventId: `${companyId}-${a.eventId}`,
        signatureToken: `${companyId}-${a.signatureToken}`,
      }));

    db.contracts = [...clonedContracts, ...db.contracts];
    db.addenda = [...clonedAddenda, ...db.addenda];
    seeded.add(companyId);
    db.seededCompanyIds = Array.from(seeded);
    writeDb(db);
  } else if (!db.seededCompanyIds) {
    db.seededCompanyIds = Array.from(seeded);
  }
  return db;
}

export const juridicoService = {
  async getCompanyLegalData(companyId: string): Promise<{
    contracts: LegalContract[];
    addenda: ContractAddendum[];
    templates: ContractTemplate[];
  }> {
    await delay(25);
    const db = ensureCompanyLegalSeeded(readDb(), companyId);
    const contracts = db.contracts
      .filter((c) => c.companyId === companyId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((c) => ({ ...c }));
    const addenda = db.addenda
      .filter((a) => a.companyId === companyId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => ({ ...a }));
    const templates = db.templates
      .filter((t) => t.companyId === null || t.companyId === companyId)
      .map((t) => ({ ...t }));
    return { contracts, addenda, templates };
  },

  async createContract(input: {
    companyId: string;
    companyDisplayName: string;
    companyLegalName: string;
    companyDocument: string;
    companyCityState: string;
    templateId: string;
    templateTitle: string;
    clientId: string;
    clientName: string;
    clientDocument: string;
    clientEmail: string;
    clientWhatsapp: string;
    eventId: string;
    eventTitle: string;
    eventDate: string;
    eventVenue: string;
    eventGuests: number;
    totalValue: number;
    paymentSummary: string;
    title: string;
    body: string;
    sendForSignature: boolean;
  }): Promise<LegalContract> {
    await delay(50);
    const db = readDb();
    const now = new Date().toISOString();
    const code = generateNextContractCode(db.contracts);
    const id = `ctr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

    const envelope = await signatureProvider.createSignatureEnvelope({
      documentId: id,
      documentCode: code,
      title: input.title,
      signerName: input.clientName,
      signerEmail: input.clientEmail,
      signerPhone: input.clientWhatsapp,
    });

    const created: LegalContract = {
      id,
      companyId: input.companyId,
      companyDisplayName: input.companyDisplayName,
      companyLegalName: input.companyLegalName,
      companyDocument: input.companyDocument,
      companyCityState: input.companyCityState,
      code,
      templateId: input.templateId,
      templateTitle: input.templateTitle,
      clientId: input.clientId,
      clientName: input.clientName,
      clientDocument: input.clientDocument,
      clientEmail: input.clientEmail,
      clientWhatsapp: input.clientWhatsapp,
      eventId: input.eventId,
      eventTitle: input.eventTitle,
      eventDate: input.eventDate,
      eventVenue: input.eventVenue,
      eventGuests: input.eventGuests,
      totalValue: input.totalValue,
      paymentSummary: input.paymentSummary,
      title: input.title.trim(),
      body: input.body,
      status: input.sendForSignature ? 'AGUARDANDO_ASSINATURA' : 'RASCUNHO',
      signatureToken: envelope.signatureToken,
      providerDocumentId: envelope.providerDocumentId,
      createdAt: now,
      updatedAt: now,
      sentAt: input.sendForSignature ? now : undefined,
    };

    db.contracts = [created, ...db.contracts];
    writeDb(db);
    return { ...created };
  },

  async updateContractStatus(
    contractId: string,
    status: ContractStatus
  ): Promise<LegalContract> {
    await delay(40);
    const db = readDb();
    const idx = db.contracts.findIndex((c) => c.id === contractId);
    if (idx === -1) throw new Error('Contrato não encontrado.');

    const current = db.contracts[idx];
    const now = new Date().toISOString();
    let providerDocumentId = current.providerDocumentId;
    let signatureToken = current.signatureToken;

    if (status === 'AGUARDANDO_ASSINATURA' && !providerDocumentId) {
      const envelope = await signatureProvider.createSignatureEnvelope({
        documentId: current.id,
        documentCode: current.code,
        title: current.title,
        signerName: current.clientName,
        signerEmail: current.clientEmail,
        signerPhone: current.clientWhatsapp,
        existingToken: current.signatureToken,
      });
      providerDocumentId = envelope.providerDocumentId;
      signatureToken = envelope.signatureToken;
    }

    if (status === 'CANCELADO' && providerDocumentId) {
      await signatureProvider.cancelSignatureEnvelope(providerDocumentId);
    }

    const updated: LegalContract = {
      ...current,
      status,
      providerDocumentId,
      signatureToken,
      updatedAt: now,
      sentAt: status === 'AGUARDANDO_ASSINATURA' ? current.sentAt || now : current.sentAt,
    };
    db.contracts[idx] = updated;
    writeDb(db);
    return { ...updated };
  },

  async createAddendum(input: {
    contract: LegalContract;
    title: string;
    category: AddendumCategory;
    description: string;
    additionalValue: number;
    currentDateIso: string;
    generatedChargeId?: string;
  }): Promise<ContractAddendum> {
    await delay(50);
    const db = readDb();
    const existingForContract = db.addenda.filter((a) => a.contractId === input.contract.id);
    const nextNumber = existingForContract.length + 1;
    const id = `add-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const code = `${input.contract.code}-AD${String(nextNumber).padStart(2, '0')}`;

    const body = buildAddendumBody({
      addendumNumber: nextNumber,
      contractCode: input.contract.code,
      contractTitle: input.contract.title,
      companyLegalName: input.contract.companyLegalName,
      companyDocument: input.contract.companyDocument,
      companyCityState: input.contract.companyCityState,
      clientName: input.contract.clientName,
      clientDocument: input.contract.clientDocument,
      eventTitle: input.contract.eventTitle,
      eventDate: input.contract.eventDate,
      eventVenue: input.contract.eventVenue,
      category: input.category,
      description: input.description,
      additionalValue: input.additionalValue,
      currentDateIso: input.currentDateIso,
    });

    const envelope = await signatureProvider.createSignatureEnvelope({
      documentId: id,
      documentCode: code,
      title: input.title,
      signerName: input.contract.clientName,
      signerPhone: input.contract.clientWhatsapp,
    });

    const created: ContractAddendum = {
      id,
      companyId: input.contract.companyId,
      companyDisplayName: input.contract.companyDisplayName,
      companyLegalName: input.contract.companyLegalName,
      companyDocument: input.contract.companyDocument,
      companyCityState: input.contract.companyCityState,
      contractId: input.contract.id,
      contractCode: input.contract.code,
      contractTitle: input.contract.title,
      clientId: input.contract.clientId,
      clientName: input.contract.clientName,
      clientDocument: input.contract.clientDocument,
      clientWhatsapp: input.contract.clientWhatsapp,
      eventId: input.contract.eventId,
      eventTitle: input.contract.eventTitle,
      eventDate: input.contract.eventDate,
      eventVenue: input.contract.eventVenue,
      number: nextNumber,
      title: input.title.trim(),
      category: input.category,
      description: input.description.trim(),
      additionalValue: input.additionalValue,
      body,
      status: 'AGUARDANDO_ASSINATURA',
      signatureToken: envelope.signatureToken,
      providerDocumentId: envelope.providerDocumentId,
      generatedChargeId: input.generatedChargeId,
      createdAt: new Date().toISOString(),
    };

    db.addenda = [created, ...db.addenda];
    writeDb(db);
    return { ...created };
  },

  /**
   * Aditivo Relâmpago do "Dia D": cria e assina instantaneamente um Termo Aditivo
   * com assinatura coletada na tela do celular e vincula à cobrança Pix gerada na hora.
   */
  async createInstantSignedAddendum(input: {
    companyId: string;
    companyDisplayName: string;
    companyLegalName: string;
    companyDocument: string;
    companyCityState: string;
    clientId: string;
    clientName: string;
    clientDocument: string;
    clientWhatsapp?: string;
    eventId: string;
    eventTitle: string;
    eventDate: string;
    eventVenue: string;
    title: string;
    category: AddendumCategory;
    description: string;
    additionalValue: number;
    currentDateIso: string;
    signerName: string;
    signerCpf: string;
    signatureImageBase64: string;
    generatedChargeId?: string;
  }): Promise<ContractAddendum> {
    await delay(50);
    const db = readDb();
    const parentContract = db.contracts.find(
      (c) => c.companyId === input.companyId && c.eventId === input.eventId
    );

    const contractId = parentContract?.id || `ctr-diad-${input.eventId}`;
    const contractCode = parentContract?.code || `DIAD-${input.eventDate.replace(/-/g, '')}`;
    const contractTitle = parentContract?.title || `Prestação de Serviços · ${input.eventTitle}`;

    const existingCount = db.addenda.filter(
      (a) => a.companyId === input.companyId && a.eventId === input.eventId
    ).length;
    const nextNumber = existingCount + 1;
    const id = `add-diad-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const code = `${contractCode}-AD${String(nextNumber).padStart(2, '0')}`;

    const body = buildAddendumBody({
      addendumNumber: nextNumber,
      contractCode,
      contractTitle,
      companyLegalName: input.companyLegalName,
      companyDocument: input.companyDocument,
      companyCityState: input.companyCityState,
      clientName: input.clientName,
      clientDocument: input.clientDocument || input.signerCpf || 'Não informado',
      eventTitle: input.eventTitle,
      eventDate: input.eventDate,
      eventVenue: input.eventVenue,
      category: input.category,
      description: input.description,
      additionalValue: input.additionalValue,
      currentDateIso: input.currentDateIso,
    });

    const envelope = await signatureProvider.createSignatureEnvelope({
      documentId: id,
      documentCode: code,
      title: input.title,
      signerName: input.signerName,
      signerPhone: input.clientWhatsapp,
    });

    const certificate = await signatureProvider.completeSignature({
      providerDocumentId: envelope.providerDocumentId,
      documentCode: code,
      documentBody: body,
      signerName: input.signerName,
      signerCpf: input.signerCpf || input.clientDocument || '000.000.000-00',
      signatureImageBase64: input.signatureImageBase64,
      acceptedTerms: true,
    });

    const created: ContractAddendum = {
      id,
      companyId: input.companyId,
      companyDisplayName: input.companyDisplayName,
      companyLegalName: input.companyLegalName,
      companyDocument: input.companyDocument,
      companyCityState: input.companyCityState,
      contractId,
      contractCode,
      contractTitle,
      clientId: input.clientId,
      clientName: input.clientName,
      clientDocument: input.signerCpf || input.clientDocument || 'Não informado',
      clientWhatsapp: input.clientWhatsapp || '',
      eventId: input.eventId,
      eventTitle: input.eventTitle,
      eventDate: input.eventDate,
      eventVenue: input.eventVenue,
      number: nextNumber,
      title: input.title.trim(),
      category: input.category,
      description: input.description.trim(),
      additionalValue: input.additionalValue,
      body,
      status: 'ASSINADO',
      signatureToken: envelope.signatureToken,
      providerDocumentId: envelope.providerDocumentId,
      signatureCertificate: certificate,
      generatedChargeId: input.generatedChargeId,
      createdAt: certificate.signedAt,
    };

    db.addenda = [created, ...db.addenda];
    writeDb(db);
    return { ...created };
  },

  async saveTemplate(input: {
    id?: string;
    companyId: string | null;
    title: string;
    category: TemplateCategory;
    description: string;
    body: string;
  }): Promise<ContractTemplate> {
    await delay(40);
    const db = readDb();
    const now = new Date().toISOString();

    if (input.id) {
      const idx = db.templates.findIndex((t) => t.id === input.id);
      if (idx !== -1) {
        const updated: ContractTemplate = {
          ...db.templates[idx],
          title: input.title.trim(),
          category: input.category,
          description: input.description.trim(),
          body: input.body,
          updatedAt: now,
        };
        db.templates[idx] = updated;
        writeDb(db);
        return { ...updated };
      }
    }

    const created: ContractTemplate = {
      id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      companyId: input.companyId,
      title: input.title.trim(),
      category: input.category,
      description: input.description.trim(),
      body: input.body,
      isSystemDefault: false,
      updatedAt: now,
    };
    db.templates = [created, ...db.templates];
    writeDb(db);
    return { ...created };
  },

  async duplicateTemplate(templateId: string, companyId: string): Promise<ContractTemplate> {
    await delay(40);
    const db = readDb();
    const source = db.templates.find((t) => t.id === templateId);
    if (!source) throw new Error('Modelo não encontrado.');

    const copy: ContractTemplate = {
      id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      companyId,
      title: `${source.title} (Cópia)`,
      category: source.category,
      description: source.description,
      body: source.body,
      isSystemDefault: false,
      updatedAt: new Date().toISOString(),
    };
    db.templates = [copy, ...db.templates];
    writeDb(db);
    return { ...copy };
  },

  async deleteTemplate(templateId: string): Promise<void> {
    await delay(30);
    const db = readDb();
    db.templates = db.templates.filter((t) => t.id !== templateId || t.isSystemDefault);
    writeDb(db);
  },

  /**
   * Public token resolver used by /assinar/:token without requiring login.
   */
  async getPublicDocumentByToken(token: string): Promise<PublicSignableDocument | null> {
    const normalized = decodeURIComponent(token.trim());
    if (!normalized) return null;
    if (isCloudflareApiConfigured()) {
      return apiClient.getPublicContract(normalized);
    }
    await delay(30);
    const db = readDb();

    const contract = db.contracts.find((c) => c.signatureToken === normalized);
    if (contract) {
      return {
        kind: 'CONTRACT',
        id: contract.id,
        code: contract.code,
        title: contract.title,
        companyDisplayName: contract.companyDisplayName,
        companyLegalName: contract.companyLegalName,
        companyDocument: contract.companyDocument,
        companyCityState: contract.companyCityState,
        clientName: contract.clientName,
        clientDocument: contract.clientDocument,
        eventTitle: contract.eventTitle,
        eventDate: contract.eventDate,
        eventVenue: contract.eventVenue,
        eventGuests: contract.eventGuests,
        totalValue: contract.totalValue,
        body: contract.body,
        status: contract.status,
        signatureToken: contract.signatureToken,
        providerDocumentId: contract.providerDocumentId,
        createdAt: contract.createdAt,
        signatureCertificate: contract.signatureCertificate
          ? { ...contract.signatureCertificate }
          : undefined,
      };
    }

    const addendum = db.addenda.find((a) => a.signatureToken === normalized);
    if (addendum) {
      return {
        kind: 'ADDENDUM',
        id: addendum.id,
        code: `${addendum.contractCode}-AD${String(addendum.number).padStart(2, '0')}`,
        title: `Termo Aditivo nº ${String(addendum.number).padStart(2, '0')} · ${addendum.title}`,
        companyDisplayName: addendum.companyDisplayName,
        companyLegalName: addendum.companyLegalName,
        companyDocument: addendum.companyDocument,
        companyCityState: addendum.companyCityState,
        clientName: addendum.clientName,
        clientDocument: addendum.clientDocument,
        eventTitle: addendum.eventTitle,
        eventDate: addendum.eventDate,
        eventVenue: addendum.eventVenue,
        totalValue: addendum.additionalValue,
        body: addendum.body,
        status: addendum.status,
        signatureToken: addendum.signatureToken,
        providerDocumentId: addendum.providerDocumentId,
        createdAt: addendum.createdAt,
        signatureCertificate: addendum.signatureCertificate
          ? { ...addendum.signatureCertificate }
          : undefined,
        parentContractCode: addendum.contractCode,
      };
    }

    return null;
  },

  /**
   * Public signing completion endpoint used by /assinar/:token.
   */
  async signPublicDocumentByToken(
    token: string,
    payload: {
      signerName: string;
      signerCpf: string;
      signatureImageBase64: string;
      acceptedTerms: boolean;
    }
  ): Promise<{ document: PublicSignableDocument; certificate: SignatureCertificate }> {
    const normalized = decodeURIComponent(token.trim());
    if (isCloudflareApiConfigured()) {
      const signed = await apiClient.signPublicContract(normalized, payload);
      const refreshed = await apiClient.getPublicContract(normalized);
      if (!refreshed) {
        throw new Error('Documento assinado, mas não foi possível recarregar o certificado.');
      }
      return { document: refreshed, certificate: signed.certificate };
    }
    await delay(60);
    const db = readDb();

    const contractIdx = db.contracts.findIndex((c) => c.signatureToken === normalized);
    if (contractIdx !== -1) {
      const target = db.contracts[contractIdx];
      if (target.status === 'CANCELADO') {
        throw new Error('Este contrato foi cancelado e não pode mais ser assinado.');
      }
      if (target.status === 'ASSINADO' && target.signatureCertificate) {
        const doc = (await this.getPublicDocumentByToken(normalized))!;
        return { document: doc, certificate: target.signatureCertificate };
      }

      const certificate = await signatureProvider.completeSignature({
        providerDocumentId: target.providerDocumentId || `ENV-BEL-${target.code}`,
        documentCode: target.code,
        documentBody: target.body,
        signerName: payload.signerName,
        signerCpf: payload.signerCpf,
        signatureImageBase64: payload.signatureImageBase64,
        acceptedTerms: payload.acceptedTerms,
      });

      const updated: LegalContract = {
        ...target,
        status: 'ASSINADO',
        clientDocument: payload.signerCpf,
        updatedAt: certificate.signedAt,
        signatureCertificate: certificate,
      };
      db.contracts[contractIdx] = updated;
      writeDb(db);
      const doc = (await this.getPublicDocumentByToken(normalized))!;
      return { document: doc, certificate };
    }

    const addIdx = db.addenda.findIndex((a) => a.signatureToken === normalized);
    if (addIdx !== -1) {
      const target = db.addenda[addIdx];
      if (target.status === 'CANCELADO') {
        throw new Error('Este termo aditivo foi cancelado e não pode mais ser assinado.');
      }
      if (target.status === 'ASSINADO' && target.signatureCertificate) {
        const doc = (await this.getPublicDocumentByToken(normalized))!;
        return { document: doc, certificate: target.signatureCertificate };
      }

      const code = `${target.contractCode}-AD${String(target.number).padStart(2, '0')}`;
      const certificate = await signatureProvider.completeSignature({
        providerDocumentId: target.providerDocumentId || `ENV-BEL-${code}`,
        documentCode: code,
        documentBody: target.body,
        signerName: payload.signerName,
        signerCpf: payload.signerCpf,
        signatureImageBase64: payload.signatureImageBase64,
        acceptedTerms: payload.acceptedTerms,
      });

      const updated: ContractAddendum = {
        ...target,
        status: 'ASSINADO',
        clientDocument: payload.signerCpf,
        signatureCertificate: certificate,
      };
      db.addenda[addIdx] = updated;
      writeDb(db);
      const doc = (await this.getPublicDocumentByToken(normalized))!;
      return { document: doc, certificate };
    }

    throw new Error('Documento não encontrado para o link informado.');
  },
};
