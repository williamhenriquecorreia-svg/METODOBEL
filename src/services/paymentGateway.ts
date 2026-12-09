import { BRAND_CONFIG } from '../config/brand';
import { calculateSplit, DEFAULT_PLATFORM_FEE_RULE } from '../modules/financeiro/financeCalculations';
import type { PaymentMethod, PlatformFeeRule } from '../modules/financeiro/types';
import { apiClient, isCloudflareApiConfigured } from './apiClient';

export type PaymentGatewayProvider = 'ASAAS' | 'PAGARME' | 'EFI' | 'SANDBOX_DEMO';

export interface GatewayCreateChargeRequest {
  companyId: string;
  subaccountWalletId?: string;
  customerName: string;
  customerDocument?: string;
  customerEmail?: string;
  description: string;
  method: PaymentMethod;
  grossAmount: number;
  dueDate: string; // YYYY-MM-DD
  feeRule?: PlatformFeeRule;
}

export interface GatewayCreateChargeResponse {
  gatewayChargeId: string;
  provider: PaymentGatewayProvider;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED';
  grossAmount: number;
  platformSplitFee: number;
  buffetNetAmount: number;
  paymentLink: string;
  pixCopyPaste?: string;
  boletoBarcode?: string;
}

export interface GatewayCancelChargeResponse {
  gatewayChargeId: string;
  cancelled: boolean;
  cancelledAt: string;
}

export interface GatewaySubaccountStatus {
  companyId: string;
  provider: PaymentGatewayProvider;
  subaccountId: string;
  kycStatus: 'APPROVED' | 'PENDING_DOCUMENTS' | 'UNDER_REVIEW';
  pixEnabled: boolean;
  boletoEnabled: boolean;
  cardEnabled: boolean;
  splitConfigured: boolean;
}

export interface PaymentGatewayAdapter {
  readonly provider: PaymentGatewayProvider;
  createCharge(request: GatewayCreateChargeRequest): Promise<GatewayCreateChargeResponse>;
  cancelCharge(gatewayChargeId: string): Promise<GatewayCancelChargeResponse>;
  getSubaccountStatus(companyId: string): Promise<GatewaySubaccountStatus>;
}

function generateDeterministicCode(seed: string, length: number): string {
  let out = '';
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let v = Math.abs(h);
  while (out.length < length) {
    v = (v * 1664525 + 1013904223) >>> 0;
    out += String(v);
  }
  return out.slice(0, length);
}

/**
 * Hybrid Payment Gateway adapter.
 * - When `VITE_API_BASE_URL` is configured (Cloudflare Pages), calls the server-side
 *   Cloudflare Pages Function (`functions/api/payments/create-split-charge.ts`),
 *   keeping `PAYMENT_GATEWAY_KEY` and `PLATFORM_SPLIT_WALLET_ID` strictly on the server.
 * - Otherwise, runs the deterministic local Sandbox/Demo engine for preview mode.
 */
class SandboxPaymentGateway implements PaymentGatewayAdapter {
  readonly provider: PaymentGatewayProvider = 'SANDBOX_DEMO';

  async createCharge(request: GatewayCreateChargeRequest): Promise<GatewayCreateChargeResponse> {
    if (isCloudflareApiConfigured()) {
      const response = await apiClient.createSplitCharge({
        companyId: request.companyId,
        buffetSubaccountWalletId: request.subaccountWalletId,
        customerName: request.customerName,
        description: request.description,
        method: request.method,
        grossAmount: request.grossAmount,
        dueDate: request.dueDate,
      });
      return {
        gatewayChargeId: response.gatewayChargeId,
        provider: response.provider,
        status: response.status,
        grossAmount: response.grossAmount,
        platformSplitFee: response.platformSplitFee,
        buffetNetAmount: response.buffetNetAmount,
        paymentLink: response.paymentLink,
        pixCopyPaste: response.pixCopyPaste,
        boletoBarcode: response.boletoBarcode,
      };
    }

    const split = calculateSplit(
      request.grossAmount,
      request.method,
      request.feeRule ?? DEFAULT_PLATFORM_FEE_RULE
    );
    const uniqueSuffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
    const gatewayChargeId = `BEL_CHG_${uniqueSuffix}`;
    const paymentLink = `https://faturas.buffetech.com.br/c/${gatewayChargeId}`;

    const digits = generateDeterministicCode(
      `${gatewayChargeId}-${request.grossAmount}`,
      47
    );

    const pixCopyPaste =
      request.method === 'PIX'
        ? `00020126580014BR.GOV.BCB.PIX0136buffetech-split-${uniqueSuffix.toLowerCase()}5204000053039865406${split.grossAmount.toFixed(2)}5802BR5916${BRAND_CONFIG.payName.toUpperCase()}6009SAO PAULO62070503***6304A1B2`
        : undefined;

    const boletoBarcode =
      request.method === 'BOLETO'
        ? `${digits.slice(0, 5)}.${digits.slice(5, 10)} ${digits.slice(10, 15)}.${digits.slice(15, 21)} ${digits.slice(21, 26)}.${digits.slice(26, 32)} ${digits.slice(32, 33)} ${digits.slice(33, 47)}`
        : undefined;

    return {
      gatewayChargeId,
      provider: this.provider,
      status: 'PENDING',
      grossAmount: split.grossAmount,
      platformSplitFee: split.platformFee,
      buffetNetAmount: split.buffetNetAmount,
      paymentLink,
      pixCopyPaste,
      boletoBarcode,
    };
  }

  async cancelCharge(gatewayChargeId: string): Promise<GatewayCancelChargeResponse> {
    return {
      gatewayChargeId,
      cancelled: true,
      cancelledAt: new Date().toISOString(),
    };
  }

  async getSubaccountStatus(companyId: string): Promise<GatewaySubaccountStatus> {
    return {
      companyId,
      provider: this.provider,
      subaccountId: `sub_${companyId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}`,
      kycStatus: 'APPROVED',
      pixEnabled: true,
      boletoEnabled: true,
      cardEnabled: true,
      splitConfigured: true,
    };
  }
}

export const paymentGateway: PaymentGatewayAdapter = new SandboxPaymentGateway();
