import type {
  ActionDecisionResponse,
  AuraEventEnvelope,
  RunSubmitResponse,
  TelemetrySnapshot,
} from './types';

export interface AuraBridge {
  submit(goal: string): Promise<RunSubmitResponse>;
  respond(runId: string, actionId: string, approve: boolean): Promise<ActionDecisionResponse>;
  onEvent(cb: (payload: AuraEventEnvelope) => void): () => void;
  onTelemetry(cb: (payload: TelemetrySnapshot) => void): () => void;
}

declare global {
  interface Window {
    aura?: AuraBridge;
  }
}

export {};
