export const SLOT_PRESETS = [
  'Talk',
  'Break',
  'Keynote',
  'Panel',
  'Worship',
  'Sermon',
  'Music',
  'Prayer',
  'Offering',
  'Communion',
  'Media',
  'Ceremony'
] as const;

export type SlotType = string;


export interface Slot {
  id: string;
  title: string;
  speaker: string;
  durationMinutes: number;
  type: SlotType;
  actualDuration?: number; // For analytics
  details?: string; // Additional detailed description
  productionNotes?: string; // Phase 18: Internal cues for staff
  prompterText?: string; // Teleprompter content
}

export interface Program {
  id: string;
  title: string;
  subtitle: string;
  date: string;
  startTime: string; // "HH:mm" 24h format
  endTime?: string; // "HH:mm" 24h format (Target end time)
  organizationId?: string;
  estimatedAttendees?: number; // Phase 3
  averageHourlyRate?: number; // Phase 3
  slots: Slot[];
  // Timer State (Persisted in DB)
  isManualMode?: boolean;
  isOnHold?: boolean;
  holdMessage?: string;
  currentSlotIndex?: number;
  isTimerActive?: boolean;
  timerStartTimestamp?: number | null;
  secondsElapsed?: number;
  slug?: string;
  isPublic?: boolean;
  status?: 'draft' | 'live' | 'concluded' | 'archived';
  _filePath?: string;
  _fileName?: string;
}

export interface AnalyticsData {
  name: string;
  planned: number;
  actual: number;
}

// Phase 1: Identity & Organizations
export type UserRole = 'admin' | 'manager' | 'operator' | 'speaker';

export interface Profile {
  id: string;
  fullName: string;
  avatarUrl?: string;
  userId?: string;
  subscriptionStatus?: 'free' | 'pro' | 'enterprise';
}
export interface TimerState {
  programId: string;
  isTimerActive: boolean;
  currentSlotIndex: number;
  secondsElapsed: number;
  timerStartTimestamp: number | null;
  isOnHold?: boolean;
  holdMessage?: string;
  status?: 'draft' | 'live' | 'concluded';
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string;
  brandColor?: string;
  subscriptionStatus?: 'free' | 'pro' | 'enterprise';
  stripeCustomerId?: string;
  createdBy: string;
  createdAt: string;
  isLocalFolder?: boolean;
  folderPath?: string;
  role?: UserRole;
}

export interface OrganizationMember {
  id: string;
  organizationId: string;
  userId: string;
  role: UserRole;
}

// Event Logger (Isolated Reverse-Rundown / As-Run Capture)
export interface LoggedSlot {
  id: string;
  title: string;
  speaker: string;
  category: string;
  notes: string;
  startedAt: number; // Epoch ms when slot started
  endedAt?: number | null; // Epoch ms when slot concluded (null/undefined while active)
  pausedMs?: number; // Accumulated pause ms during this slot
  durationSeconds: number; // Exact recorded seconds (for finished slots; live derived for active slot)
}

export interface EventLog {
  id: string;
  organizationId?: string;
  title: string;
  subtitle?: string;
  date: string; // "YYYY-MM-DD"
  status: 'logging' | 'paused' | 'completed';
  startedAt: number;
  endedAt?: number | null;
  pausedAt?: number | null;
  totalPausedMs?: number;
  slots: LoggedSlot[];
  lastSplitAt?: number;
  lastSplitBy?: string;
  shareSlug?: string;
  isPublicReport?: boolean;
  convertedProgramId?: string;
  createdBy?: string;
  createdAt: number;
  updatedAt: number;
}