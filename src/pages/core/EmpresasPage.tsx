import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  Edit3,
  KeyRound,
  Loader2,
  Plus,
  Power,
  Search,
  ShieldAlert,
  Trash2,
  UserRound,
} from 'lucide-react';
import { CompanyFormFields } from '../../components/common/CompanyFormFields';
import { EmptyState } from '../../components/common/EmptyState';
import { Modal } from '../../components/common/Modal';
import {
  DataOriginFilterBar,
  matchesDataOrigin,
  TestDataBadge,
} from '../../components/common/TestDataControls';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { canManageTestData } from '../../services/testDataService';
import {
  canUserDeleteCompany,
  type Company,
  type CompanyDeletionPreview,
  type CompanyType,
  type DataOriginFilter,
} from '../../types';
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
  const { user } = useAuth();
  const {
    companies,
    activeCompany,
    selectActiveCompany,
    createCompany,
    updateCompany,
    getCompanyDeletionPreview,
    deleteCompany,
  } = useWorkspace();

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | CompanyType>('ALL');
  const [originFilter, setOriginFilter] = useState<DataOriginFilter>('REAL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [form, setForm] = useState<CompanyFormInput>(EMPTY_FORM);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Reinforced 3-lock deletion modal state
  const [deleteTarget, setDeleteTarget] = useState<Company | null>(null);
  const [preview, setPreview] = useState<CompanyDeletionPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [typedName, setTypedName] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canSeeOriginFilter = canManageTestData(user);
  const originCounts = useMemo(
    () => ({
      real: companies.filter((c) => !c.isTestData).length,
      testPf: companies.filter((c) => c.isTestData && (c.testKind || c.type) === 'PF').length,
      testPj: companies.filter((c) => c.isTestData && (c.testKind || c.type) === 'PJ').length,
      all: companies.length,
    }),
    [companies]
  );

  const filteredCompanies = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return companies.filter((company) => {
      if (canSeeOriginFilter && !matchesDataOrigin(company, originFilter)) return false;
      if (!canSeeOriginFilter && company.isTestData) return false;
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
  }, [companies, searchQuery, typeFilter, originFilter, canSeeOriginFilter]);

  const openCreateModal = () => {
    setEditingCompany(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setFormError(null);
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
    setFormError(null);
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
    setFormError(null);
    const validationErrors = validateCompanyForm(form, { skipExtendedFields: true });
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
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Não foi possível salvar a operação.');
    } finally {
      setSubmitting(false);
    }
  };

  const openDeleteModal = async (company: Company) => {
    setDeleteTarget(company);
    setPreview(null);
    setPreviewError(null);
    setDeleteError(null);
    setTypedName('');
    setAcknowledged(false);
    setTotpCode('');
    setLoadingPreview(true);
    try {
      const loadedPreview = await getCompanyDeletionPreview(company.id);
      setPreview(loadedPreview);
    } catch (err) {
      setPreviewError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os vínculos desta operação.'
      );
    } finally {
      setLoadingPreview(false);
    }
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setDeleteTarget(null);
    setPreview(null);
    setPreviewError(null);
    setDeleteError(null);
    setTypedName('');
    setAcknowledged(false);
    setTotpCode('');
  };

  const deleteTargetName = deleteTarget
    ? preview?.displayName || getCompanyDisplayName(deleteTarget)
    : '';
  const cleanTotp = totpCode.replace(/\s+/g, '');
  const canSubmitDelete =
    Boolean(deleteTarget) &&
    !loadingPreview &&
    Boolean(preview?.canDelete) &&
    !preview?.alreadyDeleted &&
    acknowledged &&
    typedName.trim() === deleteTargetName.trim() &&
    /^\d{6}$/.test(cleanTotp) &&
    !deleting;

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget || !canSubmitDelete) return;
    setDeleteError(null);
    setDeleting(true);
    try {
      await deleteCompany(deleteTarget.id, {
        typedCompanyName: typedName.trim(),
        acknowledged,
        totpCode: cleanTotp,
      });
      setDeleteTarget(null);
      setPreview(null);
      setTypedName('');
      setAcknowledged(false);
      setTotpCode('');
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir a exclusão da operação.'
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
            Minhas Operações (PF / PJ)
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Gerencie perfis autônomos e múltiplos CNPJs no mesmo login. Alterne a operação ativa a
            qualquer instante.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="h-11 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Nova Operação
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
            aria-label="Buscar operações cadastradas"
            className="w-full h-10 pl-10 pr-4 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canSeeOriginFilter && (
            <DataOriginFilterBar
              value={originFilter}
              onChange={setOriginFilter}
              counts={originCounts}
              ariaLabel="Filtrar operações por origem (Reais ou Teste PF/PJ)"
            />
          )}

          <div
            className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl self-start sm:self-auto"
            role="tablist"
            aria-label="Filtrar por tipo de operação"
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
      </div>

      {/* Companies Grid or Empty State */}
      {filteredCompanies.length === 0 ? (
        <EmptyState
          icon={<Building2 className="w-6 h-6" aria-hidden="true" />}
          title={
            companies.length === 0
              ? 'Nenhuma operação cadastrada ainda'
              : 'Nenhuma operação encontrada para este filtro'
          }
          description={
            companies.length === 0
              ? 'Cadastre sua primeira operação PF ou CNPJ para gerenciar eventos, cobranças e mentoria.'
              : 'Limpe os termos de busca ou cadastre uma nova operação PF/PJ.'
          }
          actionLabel={companies.length === 0 ? 'Cadastrar Primeira Operação' : 'Adicionar Nova Operação'}
          onAction={openCreateModal}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredCompanies.map((company) => {
            const isSelected = activeCompany?.id === company.id;
            const displayName = getCompanyDisplayName(company);
            const allowDelete = canUserDeleteCompany(user, company);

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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h2 className="text-base font-semibold text-slate-900 truncate">
                            {displayName}
                          </h2>
                          {company.isTestData && (
                            <TestDataBadge
                              isTestData
                              testKind={company.testKind || company.type}
                              compact
                            />
                          )}
                        </div>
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

                <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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

                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(company)}
                        aria-label={`Editar ${displayName}`}
                        className="min-h-[38px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors"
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
                        className="min-h-[38px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Power className="w-3.5 h-3.5" aria-hidden="true" />
                        {company.active ? 'Desativar' : 'Ativar'}
                      </button>
                    </div>

                    {allowDelete && (
                      <div className="sm:ml-1.5 sm:pl-3 sm:border-l sm:border-slate-200">
                        <button
                          type="button"
                          onClick={() => openDeleteModal(company)}
                          aria-label={`Excluir ${displayName}`}
                          className="min-h-[38px] px-3 rounded-lg border border-red-200/80 hover:border-red-300 hover:bg-red-50 text-xs font-medium text-red-700 inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Excluir
                        </button>
                      </div>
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
        title={editingCompany ? 'Editar Cadastro da Operação' : 'Cadastrar Nova Operação (PF / PJ)'}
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
            hideExtendedFields
          />

          {formError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
            >
              {formError}
            </div>
          )}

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
                  : 'Cadastrar Operação'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reinforced 3-Lock Deletion Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title="Confirmar Exclusão de Operação"
        description="Esta ação remove a operação do seu workspace. Leia atentamente os vínculos antes de confirmar."
        maxWidthClass="max-w-xl"
        onClose={closeDeleteModal}
      >
        {deleteTarget && (
          <form onSubmit={handleConfirmDelete} className="space-y-5" noValidate>
            {/* Prominent Target Identity */}
            <div className="p-4 rounded-xl border border-red-200 bg-red-50/70 flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-red-700">
                  Operação selecionada para exclusão
                </p>
                <p className="text-base font-semibold text-slate-900 break-words mt-0.5">
                  {deleteTargetName}
                </p>
                <p className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                  {deleteTarget.type === 'PJ' ? 'CNPJ' : 'CPF'}: {getCompanyDocument(deleteTarget)} ·{' '}
                  {deleteTarget.cityState}
                </p>
              </div>
            </div>

            {/* Real Backend Counts */}
            {loadingPreview ? (
              <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center gap-2.5 text-xs text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin text-amber-600" aria-hidden="true" />
                Consultando eventos, clientes, cobranças, contratos e acervo no servidor...
              </div>
            ) : previewError ? (
              <div
                role="alert"
                className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 space-y-2"
              >
                <p className="font-semibold">Não foi possível verificar os vínculos da operação</p>
                <p>{previewError}</p>
              </div>
            ) : preview ? (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Resumo real vinculado a esta operação:
                  </p>
                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                    {[
                      { label: 'Eventos futuros', value: preview.counts.upcomingEvents },
                      { label: 'Eventos concluídos', value: preview.counts.completedEvents },
                      { label: 'Clientes vinculados', value: preview.counts.clients },
                      { label: 'Cobranças em aberto', value: preview.counts.openCharges },
                      { label: 'Contratos ativos/reg.', value: preview.counts.contracts },
                      { label: 'Itens de acervo', value: preview.counts.inventoryItems },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="p-3 rounded-lg border border-slate-200 bg-slate-50/70"
                      >
                        <dt className="text-[11px] text-slate-500">{stat.label}</dt>
                        <dd className="text-base font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                          {stat.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>

                {/* Clear Consequence Statement */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 leading-relaxed space-y-1">
                  <p className="font-semibold text-slate-900">Consequências da exclusão:</p>
                  <p>
                    Ao confirmar, a operação sai imediatamente da sua lista, da busca e do seletor
                    do workspace, deixa de aparecer nos módulos e não poderá mais ser selecionada
                    por você.
                  </p>
                  <p className="text-slate-500">
                    Para proteção fiscal e contra exclusões acidentais, os registros ficam retidos por
                    30 dias para eventual restauração pelo administrador mestre/fundador antes do
                    expurgo definitivo dos dados pessoais.
                  </p>
                </div>

                {/* Blocking Dependencies */}
                {preview.blockers.length > 0 ? (
                  <div
                    role="alert"
                    className="p-4 rounded-xl border border-red-300 bg-red-50 text-xs text-red-900 space-y-2"
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" aria-hidden="true" />
                      Exclusão bloqueada por pendências ativas
                    </div>
                    <p className="text-red-800">
                      Finalize, cancele ou quite os itens abaixo antes de excluir esta operação:
                    </p>
                    <ul className="list-disc pl-5 space-y-1 font-medium">
                      {preview.blockers.map((blocker) => (
                        <li key={blocker.key}>{blocker.label}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="space-y-4 pt-1">
                    {/* Lock 1: Explicit Acknowledgment Checkbox */}
                    <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 cursor-pointer text-xs text-slate-800 leading-relaxed">
                      <input
                        type="checkbox"
                        checked={acknowledged}
                        onChange={(e) => setAcknowledged(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                      />
                      <span>
                        Estou ciente de que esta operação será excluída, sairá da lista e dos
                        módulos do meu workspace e de que esta ação não poderá ser desfeita por mim.
                      </span>
                    </label>

                    {/* Lock 2: Exact Company Name Confirmation */}
                    <div>
                      <label
                        htmlFor="confirm-delete-company-name"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Digite exatamente{' '}
                        <span className="font-semibold text-slate-900 select-all">
                          {deleteTargetName}
                        </span>{' '}
                        para liberar a exclusão:
                      </label>
                      <input
                        id="confirm-delete-company-name"
                        type="text"
                        value={typedName}
                        onChange={(e) => {
                          setTypedName(e.target.value);
                          if (deleteError) setDeleteError(null);
                        }}
                        placeholder={deleteTargetName}
                        autoComplete="off"
                        className="w-full h-10 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
                      />
                    </div>

                    {/* Lock 3: Current 6-digit TOTP Code */}
                    <div>
                      <label
                        htmlFor="confirm-delete-company-totp"
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1.5"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                        Código atual de 6 dígitos do Google Authenticator
                      </label>
                      <input
                        id="confirm-delete-company-totp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={totpCode}
                        onChange={(e) => {
                          setTotpCode(e.target.value.replace(/\D+/g, '').slice(0, 6));
                          if (deleteError) setDeleteError(null);
                        }}
                        placeholder="000000"
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white font-mono tabular-nums tracking-[0.25em] text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
                      />
                    </div>
                  </div>
                )}
              </>
            ) : null}

            {deleteError && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
              >
                {deleteError}
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={deleting}
                className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!canSubmitDelete}
                className="h-10 px-5 rounded-lg bg-red-600 hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {deleting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Excluindo...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    Excluir operação
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

