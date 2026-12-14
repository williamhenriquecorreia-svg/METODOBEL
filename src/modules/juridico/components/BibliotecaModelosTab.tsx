import React, { useRef, useState } from 'react';
import {
  CopyPlus,
  FileSignature,
  Pencil,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { Modal } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import { useToast } from '../../../contexts/ToastContext';
import { formatDateBR } from '../../../utils/formatters';
import {
  CONTRACT_VARIABLES,
  TEMPLATE_CATEGORY_LABELS,
} from '../contractEngine';
import type { ContractTemplate, TemplateCategory } from '../types';

interface BibliotecaModelosTabProps {
  templates: ContractTemplate[];
  onSaveTemplate: (input: {
    id?: string;
    title: string;
    category: TemplateCategory;
    description: string;
    body: string;
  }) => Promise<void>;
  onDuplicateTemplate: (templateId: string) => Promise<void>;
  onDeleteTemplate: (templateId: string) => Promise<void>;
  onUseTemplateInGenerator: (templateId: string) => void;
}

export function BibliotecaModelosTab({
  templates,
  onSaveTemplate,
  onDuplicateTemplate,
  onDeleteTemplate,
  onUseTemplateInGenerator,
}: BibliotecaModelosTabProps) {
  const { showToast } = useToast();
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TemplateCategory>('BUFFET_EVENTOS');
  const [description, setDescription] = useState('');
  const [body, setBody] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const openNewTemplate = () => {
    setEditingId(undefined);
    setTitle('');
    setCategory('PERSONALIZADO');
    setDescription('');
    setBody(
      'CONTRATO PARTICULAR — {{evento_nome}}\n\nCONTRATADA: {{empresa_razao}} ({{empresa_cnpj_cpf}})\nCONTRATANTE: {{cliente_nome}} ({{cliente_documento}})\n\nCLÁUSULA 1ª — DO EVENTO\nData: {{evento_data}} | Local: {{evento_local}} | Porte: {{evento_convidados}}.\n\nCLÁUSULA 2ª — DO VALOR E PARCELAMENTO\nValor Total: {{valor_total}}.\n{{resumo_parcelas}}\n\nEmitido em {{data_atual}}.'
    );
    setEditorOpen(true);
  };

  const openEditTemplate = (tpl: ContractTemplate) => {
    setEditingId(tpl.id);
    setTitle(tpl.title);
    setCategory(tpl.category);
    setDescription(tpl.description);
    setBody(tpl.body);
    setEditorOpen(true);
  };

  const handleInsertVariable = (token: string) => {
    const el = bodyRef.current;
    if (!el) {
      setBody((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const updated = body.slice(0, start) + token + body.slice(end);
    setBody(updated);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      showToast('Preencha o nome e o texto do modelo', { variant: 'warning' });
      return;
    }
    setIsSaving(true);
    try {
      await onSaveTemplate({
        id: editingId,
        title: title.trim(),
        category,
        description: description.trim() || 'Modelo jurídico personalizado do buffet.',
        body,
      });
      setEditorOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Biblioteca de Modelos Blindados {BRAND_CONFIG.name}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Minutas profissionais editáveis e duplicáveis com variáveis dinâmicas para buffets,
            espaços e freelancers.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewTemplate}
          className="min-h-[40px] px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4 text-amber-400" aria-hidden="true" />
          Novo Modelo
        </button>
      </div>

      {/* Templates Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {templates.map((tpl) => (
          <div
            key={tpl.id}
            className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-medium text-amber-700">
                  {TEMPLATE_CATEGORY_LABELS[tpl.category]}
                </span>
                <span aria-hidden="true">·</span>
                <span>{tpl.isSystemDefault ? `Padrão Blindado ${BRAND_CONFIG.name}` : 'Modelo da Operação'}</span>
                <span aria-hidden="true">·</span>
                <span>Atualizado em {formatDateBR(tpl.updatedAt)}</span>
              </div>

              <h3 className="text-base font-semibold text-slate-900 leading-snug">{tpl.title}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">{tpl.description}</p>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onUseTemplateInGenerator(tpl.id)}
                className="min-h-[38px] px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <FileSignature className="w-3.5 h-3.5" aria-hidden="true" />
                Usar no Gerador
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openEditTemplate(tpl)}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  Editar
                </button>

                <button
                  type="button"
                  onClick={() => onDuplicateTemplate(tpl.id)}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <CopyPlus className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  Duplicar
                </button>

                {!tpl.isSystemDefault && (
                  <button
                    type="button"
                    onClick={() => onDeleteTemplate(tpl.id)}
                    aria-label={`Excluir modelo ${tpl.title}`}
                    className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 bg-white hover:border-red-300 hover:text-red-600 text-slate-400 inline-flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Template Editor Modal with Clickable Dynamic Variables */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingId ? 'Editar Modelo de Contrato' : 'Novo Modelo de Contrato'}
        description="Clique em qualquer variável abaixo para inseri-la exatamente na posição do cursor no texto da minuta."
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="tpl-title" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Nome do Modelo
              </label>
              <input
                id="tpl-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Contrato de Buffet Casamento Signature"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="tpl-category" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Categoria
              </label>
              <select
                id="tpl-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as TemplateCategory)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              >
                {(Object.entries(TEMPLATE_CATEGORY_LABELS) as [TemplateCategory, string][]).map(
                  ([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  )
                )}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="tpl-desc" className="text-xs font-semibold text-slate-700 block mb-1.5">
              Resumo / Finalidade Jurídica
            </label>
            <input
              id="tpl-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Breve descrição de quando utilizar esta minuta..."
              className="w-full h-10 px-3.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {/* Clickable Variable Insertion Buttons (All 11 Required Tokens) */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <p className="text-xs font-semibold text-slate-700">
              Inserir Variável Dinâmica no Texto:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {CONTRACT_VARIABLES.map((variable) => (
                <button
                  key={variable.token}
                  type="button"
                  title={`${variable.label} (ex.: ${variable.example})`}
                  onClick={() => handleInsertVariable(variable.token)}
                  className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 bg-white hover:border-amber-500 hover:bg-amber-50 text-[11px] font-mono text-slate-800 transition-colors"
                >
                  {variable.token}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="tpl-body" className="text-xs font-semibold text-slate-700 block mb-1.5">
              Texto Integral da Minuta
            </label>
            <textarea
              id="tpl-body"
              ref={bodyRef}
              rows={15}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full p-3.5 rounded-xl border border-slate-200 bg-white focus:border-amber-500 focus:outline-none text-xs leading-relaxed text-slate-800 font-mono"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="min-h-[40px] px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[40px] px-5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              {isSaving ? 'Salvando...' : 'Salvar Modelo'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
