import React, { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Edit3,
  Plus,
  Power,
  Search,
  Trash2,
  UserRound,
} from 'lucide-react';
import { CompanyFormFields } from '../../components/common/CompanyFormFields';
import { EmptyState } from '../../components/common/EmptyState';
import { Modal } from '../../components/common/Modal';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { Company, CompanyType } from '../../types';
import {
  getCompanyDisplayName,
  getCompanyDocument,
  getTaxRegimeLabel,
} from '../../utils/formatters';
import {
  type CompanyFormInput,
  type ValidationErrors,
  validateCompanyForm,
} from '../../utils/validation';

const EMPTY_FORM: CompanyFormInput = {
  type: 'PJ',
  fullName: '',
  cpf: '',
  commercialName: '',
  legalName: '',
  tradeName: '',
  cnpj: '',
  taxRegime: 'SIMPLES_NACIONAL',
  whatsapp: '',
  cityState: '',
  pixKey: '',
};

export function EmpresasPage() {
  const {
    companies,
    activeCompany,
    selectActiveCompany,
    createCompany,
    updateCompany,
    deleteCompany,
  } = useWorkspace();

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | CompanyType>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [form, setForm] = useState<CompanyFormInput>(EMPTY_FORM);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const filteredCompanies = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return companies.filter((company) => {
      if (typeFilter !== 'ALL' && company.type !== typeFilter) return false;
      if (!query) return true;
      const searchable = [
        getCompanyDisplayName(company),
        company.legalName || '',
        company.fullName || '',
        company.cnpj || '',
        company.cpf || '',
        company.cityState,
      ]
        .join(' ')
        .toLowerCase();
      return searchable.includes(query);
    });
  }, [companies, searchQuery, typeFilter]);

  const openCreateModal = () => {
    setEditingCompany(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setModalOpen(true);
  };

  const openEditModal = (company: Company) => {
    setEditingCompany(company);
    setForm({
      type: company.type,
      fullName: company.fullName || '',
      cpf: company.cpf || '',
      commercialName: company.commercialName || '',
      legalName: company.legalName || '',
      tradeName: company.tradeName || '',
      cnpj: company.cnpj || '',
      taxRegime: company.taxRegime || 'SIMPLES_NACIONAL',
      whatsapp: company.whatsapp,
      cityState: company.cityState,
      pixKey: company.pixKey,
    });
    setErrors({});
    setModalOpen(true);
  };

  const handleFieldChange = <K extends keyof CompanyFormInput>(
    field: K,
    value: CompanyFormInput[K]
  ) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[field];
        return copy;
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validateCompanyForm(form);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    setSubmitting(true);
    try {
      const payload =
        form.type === 'PF'
          ? {
              type: 'PF' as const,
              fullName: form.fullName.trim(),
              cpf: form.cpf,
              commercialName: form.commercialName.trim(),
              legalName: undefined,
              tradeName: undefined,
              cnpj: undefined,
              taxRegime: undefined,
              whatsapp: form.whatsapp,
              cityState: form.cityState.trim(),
              pixKey: form.pixKey.trim(),
            }
          : {
              type: 'PJ' as const,
              legalName: form.legalName.trim(),
              tradeName: form.tradeName.trim(),
              cnpj: form.cnpj,
              taxRegime: form.taxRegime,
              fullName: undefined,
              cpf: undefined,
              commercialName: undefined,
              whatsapp: form.whatsapp,
              cityState: form.cityState.trim(),
              pixKey: form.pixKey.trim(),
            };

      if (editingCompany) {
        await updateCompany(editingCompany.id, payload);
      } else {
        await createCompany(payload);
      }
      setModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">Núcleo Base · Gestão Multi-Empresa</p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1">
            Minhas Empresas (PF / PJ)
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Gerencie perfis autônomos e múltiplos CNPJs no mesmo login. Alterne a empresa ativa a
            qualquer instante.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="h-11 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Nova Empresa
        </button>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nome, CNPJ, CPF ou cidade..."
            aria-label="Buscar empresas cadastradas"
            className="w-full h-10 pl-10 pr-4 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
          />
        </div>

        <div
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl self-start sm:self-auto"
          role="tablist"
          aria-label="Filtrar por tipo de empresa"
        >
          {(
            [
              { id: 'ALL', label: `Todas (${companies.length})` },
              {
                id: 'PJ',
                label: `CNPJ (${companies.filter((c) => c.type === 'PJ').length})`,
              },
              {
                id: 'PF',
                label: `CPF (${companies.filter((c) => c.type === 'PF').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={typeFilter === tab.id}
              onClick={() => setTypeFilter(tab.id)}
              className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                typeFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Companies Grid or Empty State */}
      {filteredCompanies.length === 0 ? (
        <EmptyState
          icon={<Building2 className="w-6 h-6" aria-hidden="true" />}
          title={
            companies.length === 0
              ? 'Nenhuma empresa cadastrada ainda'
              : 'Nenhuma empresa encontrada para este filtro'
          }
          description={
            companies.length === 0
              ? 'Cadastre sua primeira operação PF ou CNPJ para gerenciar eventos, cobranças e mentoria.'
              : 'Limpe os termos de busca ou cadastre uma nova operação PF/PJ.'
          }
          actionLabel={companies.length === 0 ? 'Cadastrar Primeira Empresa' : 'Adicionar Nova Empresa'}
          onAction={openCreateModal}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredCompanies.map((company) => {
            const isSelected = activeCompany?.id === company.id;
            const displayName = getCompanyDisplayName(company);
            return (
              <article
                key={company.id}
                className={`bg-white rounded-2xl border p-6 flex flex-col justify-between gap-5 transition-colors ${
                  isSelected ? 'border-amber-500 ring-1 ring-amber-500/20' : 'border-slate-200'
                } ${!company.active ? 'opacity-70' : ''}`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-amber-500 text-zinc-950'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {company.type === 'PJ' ? (
                          <Building2 className="w-5 h-5" aria-hidden="true" />
                        ) : (
                          <UserRound className="w-5 h-5" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold text-slate-900 truncate">
                          {displayName}
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5 truncate">
                          {company.type === 'PJ' ? company.legalName : company.fullName}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`text-xs font-semibold ${
                          !company.active
                            ? 'text-slate-400'
                            : isSelected
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {!company.active ? 'Inativa' : isSelected ? 'Ativa no painel' : 'Operando'}
                      </span>
                    </div>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 pt-4 border-t border-slate-100 text-xs">
                    <div>
                      <dt className="text-slate-400">
                        {company.type === 'PJ' ? 'CNPJ' : 'CPF'}
                      </dt>
                      <dd className="font-mono tabular-nums text-slate-800 font-medium mt-0.5">
                        {getCompanyDocument(company)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Enquadramento</dt>
                      <dd className="text-slate-800 font-medium mt-0.5">
                        {getTaxRegimeLabel(company.taxRegime)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">WhatsApp · Local</dt>
                      <dd className="text-slate-700 mt-0.5 truncate">
                        <span className="font-mono tabular-nums">{company.whatsapp}</span> ·{' '}
                        {company.cityState}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Chave Pix Padrão</dt>
                      <dd className="font-mono text-slate-700 mt-0.5 truncate">{company.pixKey}</dd>
                    </div>
                  </dl>
                </div>

                <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    {isSelected ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                        <Check className="w-4 h-4" aria-hidden="true" />
                        Selecionada no workspace
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={!company.active}
                        onClick={() => selectActiveCompany(company.id)}
                        className="h-9 px-3.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-white text-xs font-medium transition-colors whitespace-nowrap"
                      >
                        Definir como ativa
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(company)}
                      aria-label={`Editar ${displayName}`}
                      className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      Editar
                    </button>

                    <button
                      type="button"
                      onClick={() => updateCompany(company.id, { active: !company.active })}
                      aria-label={
                        company.active ? `Desativar ${displayName}` : `Reativar ${displayName}`
                      }
                      className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Power className="w-3.5 h-3.5" aria-hidden="true" />
                      {company.active ? 'Desativar' : 'Ativar'}
                    </button>

                    {companies.length > 1 && (
                      <button
                        type="button"
                        onClick={() => deleteCompany(company.id)}
                        aria-label={`Excluir ${displayName}`}
                        className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 text-slate-500 hover:text-red-600 flex items-center justify-center transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        title={editingCompany ? 'Editar Cadastro da Empresa' : 'Cadastrar Nova Empresa (PF / PJ)'}
        description="Preencha os dados fiscais e comerciais. Você pode alternar entre Pessoa Física (CPF) e Pessoa Jurídica (CNPJ)."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-5" noValidate>
          {/* PF / PJ Segmented Switcher */}
          <div>
            <span className="block text-xs font-medium text-slate-600 mb-2">
              Natureza da operação
            </span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setErrors({});
                  setForm((prev) => ({ ...prev, type: 'PJ' }));
                }}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                  form.type === 'PJ'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                Pessoa Jurídica (CNPJ)
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrors({});
                  setForm((prev) => ({ ...prev, type: 'PF' }));
                }}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                  form.type === 'PF'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                Pessoa Física (CPF)
              </button>
            </div>
          </div>

          <CompanyFormFields
            values={form}
            errors={errors}
            onChange={handleFieldChange}
            idPrefix="modal-company"
          />

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-medium transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              {submitting
                ? 'Salvando...'
                : editingCompany
                  ? 'Salvar Alterações'
                  : 'Cadastrar Empresa'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
