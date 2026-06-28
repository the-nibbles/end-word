import type { GameStateEmit, Spectator } from "@/shared/types";

export type PlayerExitType =
  | "LEAVE"
  | "TIMEOUT"
  | "DISCONNECT"
  | "DISSOLVE"
  | "CONVERT_TO_SPECTATOR";

export type PlayerExitEvent = {
  type: PlayerExitType;
  userId: string;
  /** For proxy actions where the caller acts on behalf of another user (e.g. host disconnecting a player). */
  targetUserId?: string;
};

export type PlayerExitResult = {
  dissolved: boolean;
  gameState: GameStateEmit | null;
};
