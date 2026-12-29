import type { TaxRegime } from '../../types';
import { maskCNPJ, maskCPF, maskPhoneBR } from '../../utils/formatters';
import type { CompanyFormInput, ValidationErrors } from '../../utils/validation';

interface CompanyFormFieldsProps {
  values: CompanyFormInput;
  errors: ValidationErrors;
  onChange: <K extends keyof CompanyFormInput>(field: K, value: CompanyFormInput[K]) => void;
  idPrefix?: string;
  hideExtendedFields?: boolean;
}

const inputBaseClass =
  'w-full h-11 px-3.5 rounded-lg border text-sm text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 transition-colors';

export function CompanyFormFields({
  values,
  errors,
  onChange,
  idPrefix = 'company',
  hideExtendedFields = false,
}: CompanyFormFieldsProps) {
  const fieldBorder = (name: string) =>
    errors[name] ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20' : 'border-slate-300';

  return (
    <div className="space-y-4">
      {values.type === 'PF' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor={`${idPrefix}-fullName`}
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Nome Completo
              </label>
              <input
                id={`${idPrefix}-fullName`}
                type="text"
                value={values.fullName}
                onChange={(e) => onChange('fullName', e.target.value)}
                placeholder="Ex: Carolina Vasconcelos"
                className={`${inputBaseClass} ${fieldBorder('fullName')}`}
              />
              {errors.fullName && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {errors.fullName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={`${idPrefix}-cpf`}
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                CPF
              </label>
              <input
                id={`${idPrefix}-cpf`}
                type="text"
                inputMode="numeric"
                value={values.cpf}
                onChange={(e) => onChange('cpf', maskCPF(e.target.value))}
                placeholder="000.000.000-00"
                maxLength={14}
                className={`${inputBaseClass} font-mono tabular-nums ${fieldBorder('cpf')}`}
              />
              {errors.cpf && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {errors.cpf}
                </p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-commercialName`}
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              {hideExtendedFields ? 'Nome Social / Apelido' : 'Nome Comercial do Buffet'}
            </label>
            <input
              id={`${idPrefix}-commercialName`}
              type="text"
              value={values.commercialName}
              onChange={(e) => onChange('commercialName', e.target.value)}
              placeholder="Ex: Atelier Carolina Gastronomia"
              className={`${inputBaseClass} ${fieldBorder('commercialName')}`}
            />
            {errors.commercialName && (
              <p className="text-xs text-red-600 mt-1" role="alert">
                {errors.commercialName}
              </p>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor={`${idPrefix}-legalName`}
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Razão Social
              </label>
              <input
                id={`${idPrefix}-legalName`}
                type="text"
                value={values.legalName}
                onChange={(e) => onChange('legalName', e.target.value)}
                placeholder="Ex: Casa Imperial Eventos Ltda"
                className={`${inputBaseClass} ${fieldBorder('legalName')}`}
              />
              {errors.legalName && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {errors.legalName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={`${idPrefix}-tradeName`}
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Nome Fantasia
              </label>
              <input
                id={`${idPrefix}-tradeName`}
                type="text"
                value={values.tradeName}
                onChange={(e) => onChange('tradeName', e.target.value)}
                placeholder="Ex: Buffet Casa Imperial"
                className={`${inputBaseClass} ${fieldBorder('tradeName')}`}
              />
              {errors.tradeName && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {errors.tradeName}
                </p>
              )}
            </div>
          </div>

          <div className={hideExtendedFields ? undefined : 'grid grid-cols-1 sm:grid-cols-2 gap-4'}>
            <div>
              <label
                htmlFor={`${idPrefix}-cnpj`}
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                CNPJ
              </label>
              <input
                id={`${idPrefix}-cnpj`}
                type="text"
                inputMode="numeric"
                value={values.cnpj}
                onChange={(e) => onChange('cnpj', maskCNPJ(e.target.value))}
                placeholder="00.000.000/0001-00"
                maxLength={18}
                className={`${inputBaseClass} font-mono tabular-nums ${fieldBorder('cnpj')}`}
              />
              {errors.cnpj && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {errors.cnpj}
                </p>
              )}
            </div>

            {!hideExtendedFields && (
              <div>
                <label
                  htmlFor={`${idPrefix}-taxRegime`}
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Regime Tributário
                </label>
                <select
                  id={`${idPrefix}-taxRegime`}
                  value={values.taxRegime}
                  onChange={(e) => onChange('taxRegime', e.target.value as TaxRegime)}
                  className={`${inputBaseClass} ${fieldBorder('taxRegime')}`}
                >
                  <option value="MEI">MEI — Microempreendedor Individual</option>
                  <option value="SIMPLES_NACIONAL">Simples Nacional</option>
                  <option value="LUCRO_PRESUMIDO">Lucro Presumido</option>
                </select>
                {errors.taxRegime && (
                  <p className="text-xs text-red-600 mt-1" role="alert">
                    {errors.taxRegime}
                  </p>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {!hideExtendedFields && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor={`${idPrefix}-whatsapp`}
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                {values.type === 'PJ' ? 'WhatsApp Comercial' : 'WhatsApp'}
              </label>
              <input
                id={`${idPrefix}-whatsapp`}
                type="tel"
                inputMode="tel"
                value={values.whatsapp}
                onChange={(e) => onChange('whatsapp', maskPhoneBR(e.target.value))}
                placeholder="(11) 99999-9999"
                maxLength={15}
                className={`${inputBaseClass} font-mono tabular-nums ${fieldBorder('whatsapp')}`}
              />
              {errors.whatsapp && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {errors.whatsapp}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={`${idPrefix}-cityState`}
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Cidade / UF
              </label>
              <input
                id={`${idPrefix}-cityState`}
                type="text"
                value={values.cityState}
                onChange={(e) => onChange('cityState', e.target.value)}
                placeholder="Ex: São Paulo/SP"
                className={`${inputBaseClass} ${fieldBorder('cityState')}`}
              />
              {errors.cityState && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {errors.cityState}
                </p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-pixKey`}
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Chave Pix Padrão
            </label>
            <input
              id={`${idPrefix}-pixKey`}
              type="text"
              value={values.pixKey}
              onChange={(e) => onChange('pixKey', e.target.value)}
              placeholder="CPF, CNPJ, e-mail, celular ou chave aleatória"
              className={`${inputBaseClass} ${fieldBorder('pixKey')}`}
            />
            {errors.pixKey && (
              <p className="text-xs text-red-600 mt-1" role="alert">
                {errors.pixKey}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
