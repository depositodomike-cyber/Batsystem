// Formato das respostas da Pluggy que o Oracle usa (docs.pluggy.ai). Só os
// campos necessários: o resto é descartado. Campos "Pro" (category, merchant)
// não vêm no plano gratuito do Meu Pluggy e não são usados.
import { z } from 'zod';

const num = z.coerce.number();
const texto = z.string();

export const esquemaAuth = z.object({ apiKey: texto.min(1) });

export const esquemaItem = z.object({
  id: texto,
  status: texto,
  executionStatus: texto.nullish(),
  connector: z.object({ id: num.nullish(), name: texto.nullish() }).nullish(),
  consentExpiresAt: texto.nullish(),
  lastUpdatedAt: texto.nullish(),
  error: z.object({ code: texto.nullish(), message: texto.nullish() }).nullish(),
});
export type PluggyItem = z.infer<typeof esquemaItem>;

export const esquemaConta = z.object({
  id: texto,
  type: texto,
  subtype: texto.nullish(),
  number: texto.nullish(),
  name: texto,
  marketingName: texto.nullish(),
  balance: num,
  currencyCode: texto.nullish(),
  creditData: z
    .object({
      creditLimit: num.nullish(),
      availableCreditLimit: num.nullish(),
      balanceCloseDate: texto.nullish(),
      balanceDueDate: texto.nullish(),
      minimumPayment: num.nullish(),
    })
    .nullish(),
});
export type PluggyConta = z.infer<typeof esquemaConta>;

export const esquemaTransacao = z.object({
  id: texto,
  description: texto,
  descriptionRaw: texto.nullish(),
  amount: num,
  amountInAccountCurrency: num.nullish(),
  currencyCode: texto.nullish(),
  date: texto,
  type: z.enum(['DEBIT', 'CREDIT']),
  status: z.enum(['POSTED', 'PENDING']).nullish(),
  operationType: texto.nullish(),
  creditCardMetadata: z
    .object({
      installmentNumber: num.nullish(),
      totalInstallments: num.nullish(),
      payeeMCC: z.union([texto, num]).nullish(),
      billId: texto.nullish(),
    })
    .nullish(),
});
export type PluggyTransacao = z.infer<typeof esquemaTransacao>;

export const esquemaInvestimento = z.object({
  id: texto,
  name: texto,
  type: texto,
  subtype: texto.nullish(),
  balance: num,
  currencyCode: texto.nullish(),
  date: texto.nullish(),
});
export type PluggyInvestimento = z.infer<typeof esquemaInvestimento>;

export const esquemaFatura = z.object({
  id: texto,
  dueDate: texto,
  totalAmount: num,
  minimumPaymentAmount: num.nullish(),
});
export type PluggyFatura = z.infer<typeof esquemaFatura>;

/** Página com `page/totalPages` (endpoints v1). */
export const esquemaPagina = z.object({
  results: z.array(z.unknown()),
  page: num.nullish(),
  totalPages: num.nullish(),
});

/** Página com cursor (endpoints v2). */
export const esquemaPaginaCursor = z.object({
  results: z.array(z.unknown()),
  next: texto.nullish(),
});

/** Erro devolvido pela Pluggy. */
export const esquemaErro = z.object({
  code: z.union([texto, num]).nullish(),
  codeDescription: texto.nullish(),
  message: texto.nullish(),
});
