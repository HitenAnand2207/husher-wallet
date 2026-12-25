/** Shapes shared by the server and the browser code. */

export interface Asset { id: string; token: string; network: string; networkName: string }

/** Husher switches coins on and off, separately for paying in and paying out. */
export interface LiveAsset extends Asset { canPay: boolean; canReceive: boolean }

export interface Config { demo: boolean; assets: LiveAsset[]; minUsdt: number; maxUsdt: number }

export type PaymentStatus = 'awaiting' | 'confirming' | 'exchanging' | 'sending' | 'complete' | 'failed';
export type RequestStatus = 'unclaimed' | 'open' | 'processing' | 'paid' | 'cancelled' | 'failed';
/** request: the receiver creates the link. send: the payer creates it and the receiver fills in their own address. */
export type Kind = 'request' | 'send';

export interface PayerRequestView {
  kind: Kind; toName: string; amountUsdt: string; note: string | null; status: RequestStatus;
}

export interface PayerPaymentView {
  id: string; status: PaymentStatus; expired: boolean; payToken: string; networkName: string; sendAmount: string;
  depositAddress: string | null; depositTag: string | null; qr: string | null;
}

export interface ClaimView { fromName: string; amountUsdt: string; note: string | null; status: RequestStatus }

export interface OwnerView {
  slug: string; kind: Kind; amountUsdt: string; note: string | null; status: RequestStatus; createdAt: string;
  receive: Asset | null; address: string | null; receiveAmount: string | null; payoutTxUrls: string[];
}
