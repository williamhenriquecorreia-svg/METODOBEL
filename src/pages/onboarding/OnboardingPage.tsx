import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, LogOut, UserRound } from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { CompanyFormFields } from '../../components/common/CompanyFormFields';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { CompanyType } from '../../types';
import {
  type CompanyFormInput,
  type ValidationErrors,
  validateCompanyForm,
} from '../../utils/validation';

const INITIAL_FORM: CompanyFormInput = {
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

export function OnboardingPage() {
  const { user, logout } = useAuth();
  const { createCompany, navigate } = useWorkspace();

  const [selectedType, setSelectedType] = useState<CompanyType | null>(null);
  const [form, setForm] = useState<CompanyFormInput>(INITIAL_FORM);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const handleChooseType = (type: CompanyType) => {
    setSelectedType(type);
    setErrors({});
    setForm((prev) => ({
      ...prev,
      type,
      fullName: type === 'PF' && !prev.fullName && user ? user.name : prev.fullName,
    }));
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validateCompanyForm(form);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    setSubmitting(true);
    try {
      await createCompany(
        form.type === 'PF'
          ? {
              type: 'PF',
              fullName: form.fullName.trim(),
              cpf: form.cpf,
              commercialName: form.commercialName.trim(),
              whatsapp: form.whatsapp,
              cityState: form.cityState.trim(),
              pixKey: form.pixKey.trim(),
            }
          : {
              type: 'PJ',
              legalName: form.legalName.trim(),
              tradeName: form.tradeName.trim(),
              cnpj: form.cnpj,
              taxRegime: form.taxRegime,
              whatsapp: form.whatsapp,
              cityState: form.cityState.trim(),
              pixKey: form.pixKey.trim(),
            }
      );
      navigate('dashboard');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="h-16 px-6 sm:px-10 bg-white border-b border-slate-200 flex items-center justify-between">
        <BrandLogo variant="full" surface="light" size="sm" />
        <div className="flex items-center gap-4">
          <span className="text-xs text-slate-500 hidden sm:inline">{user?.email}</span>
          <button
            type="button"
            onClick={logout}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1.5 px-3 py-2 rounded-lg hover:bg-slate-100 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sair
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-3xl">
          <div className="mb-8">
            <p className="text-xs font-medium text-amber-700">
              Configuração Obrigatória · Primeira Operação
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 mt-1.5 tracking-tight">
              Como você opera o seu negócio de buffet hoje?
            </h1>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed max-w-2xl">
              Cadastre seu perfil inicial para liberar o painel executivo. Depois você poderá
              adicionar quantos CNPJs ou operações PF desejar sob o mesmo login.
            </p>
          </div>

          {!selectedType ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <button
                type="button"
                onClick={() => handleChooseType('PF')}
                className="text-left group bg-white border border-slate-200 hover:border-amber-500 rounded-2xl p-6 sm:p-7 transition-all hover:shadow-md focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              >
                <div className="w-12 h-12 rounded-xl bg-slate-100 group-hover:bg-amber-50 text-slate-700 group-hover:text-amber-700 flex items-center justify-center transition-colors mb-5">
                  <UserRound className="w-6 h-6" aria-hidden="true" />
                </div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Sou Pessoa Física / Autônomo (CPF)
                </h2>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Ideal para chefs autônomos, buffets intimistas em fase de estruturação ou
                  operações em transição para abertura de CNPJ.
                </p>
                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-sm font-medium text-amber-700">
                  <span>Cadastrar com CPF</span>
                  <ArrowRight
                    className="w-4 h-4 transition-transform group-hover:translate-x-1"
                    aria-hidden="true"
                  />
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleChooseType('PJ')}
                className="text-left group bg-white border border-slate-200 hover:border-amber-500 rounded-2xl p-6 sm:p-7 transition-all hover:shadow-md focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              >
                <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center transition-colors mb-5">
                  <Building2 className="w-6 h-6" aria-hidden="true" />
                </div>
                <h2 className="text-lg font-semibold text-slate-900">Tenho Empresa(s) (CNPJ)</h2>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Para buffets formalizados (MEI, Simples Nacional ou Lucro Presumido), salões de
                  festas e grupos com múltiplos CNPJs.
                </p>
                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-sm font-medium text-amber-700">
                  <span>Cadastrar com CNPJ</span>
                  <ArrowRight
                    className="w-4 h-4 transition-transform group-hover:translate-x-1"
                    aria-hidden="true"
                  />
                </div>
              </button>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-5 mb-6 border-b border-slate-200">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    {selectedType === 'PF'
                      ? 'Cadastro Pessoa Física / Autônomo (CPF)'
                      : 'Cadastro de Empresa (CNPJ)'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Estes dados personalizam cobranças Pix, contratos e indicadores do painel.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedType(null)}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1.5 px-3 py-2 rounded-lg hover:bg-slate-100 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  Trocar tipo de cadastro
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-6" noValidate>
                <CompanyFormFields
                  values={form}
                  errors={errors}
                  onChange={handleFieldChange}
                  idPrefix="onboarding"
                />

                <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-slate-500 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                    Será definida automaticamente como sua empresa ativa.
                  </p>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="h-11 px-6 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    {submitting ? 'Salvando cadastro...' : 'Concluir e Acessar Painel'}
                    {!submitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
