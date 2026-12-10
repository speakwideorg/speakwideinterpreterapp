/**
 * Session time adjustment (Item 8). Shapes match the backend contract for
 * GET /api/session/:id/adjustment and
 * POST /api/interpreter/session/:id/adjustment.
 */
export type AdjustmentStatus =
  | 'pending'
  | 'processing'
  | 'paid'
  | 'disputed'
  | 'rejected'
  | 'expired';

export interface SessionAdjustment {
  _id: string;
  requestedAt: string;
  bookedStart: string;
  bookedEnd: string;
  bookedDurationMinutes: number;
  actualStart: string;
  actualEnd: string;
  actualMinutes: number;
  billableMinutes: number;
  reason: string;
  attachmentUrl: string | null;
  hourlyRateUsed: number;
  oldPrice: number;
  newPrice: number;
  newBeforePrice: number;
  newPlatformFee: number;
  oldInterpreterNet: number;
  newInterpreterNet: number;
  balanceDue: number;
  status: AdjustmentStatus;
  requiresAdminReview: boolean;
  paymentLinkUrl: string | null;
  chargeMode: 'off_session_pi' | 'payment_link' | 'admin_override' | null;
  disputeId: string | null;
  resolvedAt: string | null;
  adminNote: string;
}

export interface SessionAdjustmentSummary {
  featureEnabled: boolean;
  session?: {
    _id: string;
    session_ref_number?: string;
    start_date_time: string;
    end_date_time: string;
    durationMinutes: number;
    price: number;
    isOnSite: boolean;
    isPaid: boolean;
    isCompleted: boolean;
    session_status: string;
  };
  payoutHold?: boolean;
  adjustments?: SessionAdjustment[];
  activeAdjustment?: SessionAdjustment | null;
  canRequestAdjustment?: boolean;
  requestWillGoToAdmin?: boolean;
  adjustmentWindowEndsAt?: string | null;
}

export type AdjustSessionParams = {
  sessionId: string;
  sessionRef?: string;
  bookedStart: string;
  bookedEnd: string;
  isOnSite: boolean;
  adjustmentWindowEndsAt?: string | null;
  requestWillGoToAdmin?: boolean;
};

/** On-site sessions bill a 2-hour minimum (matches backend repricing). */
export const ONSITE_MINIMUM_MINUTES = 120;
export const ADJUSTMENT_REASON_MIN = 5;
export const ADJUSTMENT_REASON_MAX = 1000;

export const adjustmentStatusLabel = (adj: SessionAdjustment): string => {
  switch (adj.status) {
    case 'pending':
      return adj.requiresAdminReview
        ? 'Under admin review'
        : 'Pending client approval';
    case 'processing':
      return 'Payment processing';
    case 'paid':
      return 'Paid';
    case 'disputed':
      return 'Disputed';
    case 'rejected':
      return 'Rejected';
    case 'expired':
      return 'Expired – sent to admin';
    default:
      return adj.status;
  }
};
