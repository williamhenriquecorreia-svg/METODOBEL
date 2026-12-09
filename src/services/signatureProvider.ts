import { BRAND_CONFIG } from '../config/brand';
import {
  buildSignaturePublicUrl,
  generateSha256Hex,
} from '../modules/juridico/contractEngine';
import type {
  SignatureCertificate,
  SignatureProviderName,
} from '../modules/juridico/types';

export interface CreateSignatureEnvelopeInput {
  documentId: string;
  documentCode: string;
  title: string;
  signerName: string;
  signerEmail?: string;
  signerPhone?: string;
  existingToken?: string;
}

export interface CreateSignatureEnvelopeOutput {
  providerName: SignatureProviderName;
  providerDocumentId: string;
  signatureToken: string;
  publicSignUrl: string;
  createdAt: string;
}

export interface CompleteSignatureInput {
  providerDocumentId: string;
  documentCode: string;
  documentBody: string;
  signerName: string;
  signerCpf: string;
  signatureImageBase64: string;
  acceptedTerms: boolean;
}

export interface SignatureProviderStatus {
  activeProvider: SignatureProviderName;
  mode: 'SANDBOX' | 'PRODUCTION';
  label: string;
  supportedOfficialProviders: ('ZapSign' | 'Autentique' | 'Clicksign')[];
  legalBasis: string;
}

/**
 * Standardized e-signature provider interface prepared for future server-side
 * integration with official Brazilian e-signature APIs (ZapSign, Autentique, Clicksign).
 * Note: API secrets must NEVER live in frontend code; production adapters should
 * proxy requests through server routes (/api/signatures/*) using process.env keys.
 */
export interface SignatureProviderAdapter {
  readonly providerName: SignatureProviderName;
  createSignatureEnvelope(
    input: CreateSignatureEnvelopeInput
  ): Promise<CreateSignatureEnvelopeOutput>;
  completeSignature(input: CompleteSignatureInput): Promise<SignatureCertificate>;
  cancelSignatureEnvelope(providerDocumentId: string): Promise<{ cancelled: boolean }>;
  getProviderStatus(): SignatureProviderStatus;
}

function generateSecureToken(prefix = 'bel'): string {
  const bytes = new Uint8Array(9);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const suffix = Array.from(bytes)
    .map((b) => b.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 12);
  return `${prefix}-${suffix}`;
}

class SandboxBelSignatureProvider implements SignatureProviderAdapter {
  readonly providerName: SignatureProviderName = 'SANDBOX_BEL';

  async createSignatureEnvelope(
    input: CreateSignatureEnvelopeInput
  ): Promise<CreateSignatureEnvelopeOutput> {
    const token = input.existingToken || generateSecureToken('bel');
    const providerDocumentId = `ENV-BEL-${Date.now().toString(36).toUpperCase()}`;
    return {
      providerName: this.providerName,
      providerDocumentId,
      signatureToken: token,
      publicSignUrl: buildSignaturePublicUrl(token),
      createdAt: new Date().toISOString(),
    };
  }

  async completeSignature(input: CompleteSignatureInput): Promise<SignatureCertificate> {
    const signedAt = new Date().toISOString();
    const canonicalPayload = [
      input.providerDocumentId,
      input.documentCode,
      input.signerName.trim(),
      input.signerCpf.trim(),
      signedAt,
      input.documentBody,
    ].join('|');

    const sha256Hash = await generateSha256Hex(canonicalPayload);
    const userAgentSummary =
      typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 110) : 'Browser Web';

    return {
      signerName: input.signerName.trim(),
      signerCpf: input.signerCpf.trim(),
      signedAt,
      sha256Hash,
      signatureImageBase64: input.signatureImageBase64,
      acceptedTerms: input.acceptedTerms,
      providerName: this.providerName,
      providerDocumentId: input.providerDocumentId,
      userAgentSummary,
    };
  }

  async cancelSignatureEnvelope(_providerDocumentId: string): Promise<{ cancelled: boolean }> {
    return { cancelled: true };
  }

  getProviderStatus(): SignatureProviderStatus {
    return {
      activeProvider: this.providerName,
      mode: 'SANDBOX',
      label: `Assinatura Eletrônica ${BRAND_CONFIG.name} (Pronto para ZapSign · Autentique · Clicksign)`,
      supportedOfficialProviders: ['ZapSign', 'Autentique', 'Clicksign'],
      legalBasis: 'MP 2.200-2/2001 · Lei nº 14.063/2020 (Assinatura Eletrônica Avançada)',
    };
  }
}

export const signatureProvider: SignatureProviderAdapter = new SandboxBelSignatureProvider();
