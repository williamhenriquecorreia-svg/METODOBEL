import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Star, Trash2, Users } from 'lucide-react';
import { EmptyState, MaskedInput, Modal } from '../../../components/ui';
import { formatCurrencyBRL, parseCurrencyBRL } from '../../../utils/formatters';
import { CREW_ROLES } from '../equipeEngine';
import type { CrewRole, FreelancerProfile } from '../types';

interface BancoFreelancersTabProps {
  freelancers: FreelancerProfile[];
  onSaveFreelancer: (input: {
    id?: string;
    name: string;
    role: CrewRole;
    whatsapp: string;
    dailyRate: number;
    pixKey: string;
    rating: number;
    notes?: string;
  }) => Promise<void>;
  onDeleteFreelancer: (freelancerId: string) => Promise<void>;
}

export function BancoFreelancersTab({
  freelancers,
  onSaveFreelancer,
  onDeleteFreelancer,
}: BancoFreelancersTabProps) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | CrewRole>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [role, setRole] = useState<CrewRole>('Garçom');
  const [whatsapp, setWhatsapp] = useState('');
  const [dailyRateInput, setDailyRateInput] = useState('R$ 220,00');
  const [pixKey, setPixKey] = useState('');
  const [rating, setRating] = useState(5);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return freelancers.filter((f) => {
      if (roleFilter !== 'ALL' && f.role !== roleFilter) return false;
      if (!q) return true;
      return `${f.name} ${f.role} ${f.whatsapp} ${f.pixKey}`.toLowerCase().includes(q);
    });
  }, [freelancers, search, roleFilter]);

  const openCreateModal = () => {
    setEditingId(undefined);
    setName('');
    setRole('Garçom');
    setWhatsapp('');
    setDailyRateInput('R$ 220,00');
    setPixKey('');
    setRating(5);
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (prof: FreelancerProfile) => {
    setEditingId(prof.id);
    setName(prof.name);
    setRole(prof.role);
    setWhatsapp(prof.whatsapp);
    setDailyRateInput(formatCurrencyBRL(prof.dailyRate));
    setPixKey(prof.pixKey);
    setRating(prof.rating);
    setNotes(prof.notes || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const dailyRate = parseCurrencyBRL(dailyRateInput);
    if (!name.trim()) {
      setFormError('Informe o nome completo do profissional.');
      return;
    }
    if (!whatsapp.trim()) {
      setFormError('Informe o WhatsApp para convocação.');
      return;
    }
    if (dailyRate <= 0) {
      setFormError('Informe o valor da diária.');
      return;
    }

    setSaving(true);
    try {
      await onSaveFreelancer({
        id: editingId,
        name,
        role,
        whatsapp,
        dailyRate,
        pixKey,
        rating,
        notes,
      });
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar freelancer, função ou Pix..."
              aria-label="Buscar freelancers"
              className="w-full h-11 pl-10 pr-4 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | CrewRole)}
            aria-label="Filtrar por função"
            className="h-11 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-700"
          >
            <option value="ALL">Todas as funções ({freelancers.length})</option>
            {CREW_ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="h-11 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Novo Freelancer
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" aria-hidden="true" />}
          title="Nenhum profissional encontrado"
          description="Cadastre garçons, copeiros, cozinheiros, bartenders, recepcionistas e seguranças com diária e chave Pix."
          actionLabel="Cadastrar Profissional"
          onAction={openCreateModal}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((prof) => (
            <article
              key={prof.id}
              className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-slate-900 truncate">{prof.name}</h3>
                    <p className="text-xs text-amber-700 font-medium mt-0.5">{prof.role}</p>
                  </div>

                  <div
                    className="inline-flex items-center gap-0.5 text-amber-500 shrink-0"
                    aria-label={`Avaliação ${prof.rating} de 5 estrelas`}
                  >
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`w-3.5 h-3.5 ${
                          star <= prof.rating ? 'fill-amber-400 text-amber-500' : 'text-slate-200'
                        }`}
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                  <div>
                    <dt className="text-[11px] text-slate-400">Diária Padrão</dt>
                    <dd className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                      {formatCurrencyBRL(prof.dailyRate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-400">WhatsApp</dt>
                    <dd className="font-mono text-slate-700 mt-0.5 truncate">{prof.whatsapp}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[11px] text-slate-400">Chave Pix</dt>
                    <dd className="font-mono text-slate-700 mt-0.5 truncate">
                      {prof.pixKey || 'Não informada'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(prof)}
                  className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteFreelancer(prof.id)}
                  aria-label={`Excluir ${prof.name}`}
                  className="h-9 w-9 rounded-lg border border-slate-200 hover:bg-red-50 text-red-600 inline-flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editingId ? 'Editar Freelancer' : 'Cadastrar Profissional no Banco'}
        description="Mantenha WhatsApp, diária e chave Pix atualizados para agilizar escalas e fechamentos."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="fr-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                Nome Completo
              </label>
              <input
                id="fr-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Camila Ferreira"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="fr-role" className="block text-xs font-medium text-slate-700 mb-1.5">
                Função Principal
              </label>
              <select
                id="fr-role"
                value={role}
                onChange={(e) => setRole(e.target.value as CrewRole)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                {CREW_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <MaskedInput
              id="fr-whats"
              label="WhatsApp"
              mask="phone"
              value={whatsapp}
              onValueChange={setWhatsapp}
              placeholder="(11) 99999-9999"
            />

            <MaskedInput
              id="fr-rate"
              label="Valor da Diária (R$)"
              mask="currency"
              value={dailyRateInput}
              onValueChange={setDailyRateInput}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="fr-pix" className="block text-xs font-medium text-slate-700 mb-1.5">
                Chave Pix para Pagamento
              </label>
              <input
                id="fr-pix"
                type="text"
                value={pixKey}
                onChange={(e) => setPixKey(e.target.value)}
                placeholder="CPF, telefone ou e-mail Pix"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 font-mono text-xs sm:text-sm text-slate-900"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Avaliação Interna (1 a 5 estrelas)
              </span>
              <div className="flex items-center gap-1.5 h-10">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    aria-label={`${star} estrelas`}
                    className="h-9 w-9 rounded-lg border border-slate-200 hover:bg-amber-50 flex items-center justify-center"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        star <= rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {formError && (
            <p className="text-xs text-red-600" role="alert">
              {formError}
            </p>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold"
            >
              {saving ? 'Salvando...' : editingId ? 'Salvar Profissional' : 'Cadastrar Freelancer'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
