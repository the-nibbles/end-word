"use client";

import { GameState, Player } from "@/shared/types";
import { isPlayerTurn } from "@/shared/utils";
import { useUserStore } from "../store/userStore";
import { useState } from "react";
import { ConsoleTransport, LogLayer } from 'loglayer';
import { Files, isLoggingEnabled } from "@/lib/client/logging-manager";

const L: Files = "useGameState";
const logger = new LogLayer({
	transport: new ConsoleTransport({
		logger: console,
		enabled: isLoggingEnabled(L),
		appendObjectData: true
	})
}).withPrefix(L)

export function useGameState(gameState: GameState, currentPlayer: Player) {
	const playerName = useUserStore((s) => s.playerName);

	const isSubmitting = gameState.submitting ?? false;
	const isGamePlaying = gameState.status === "playing";

	const playerCount = gameState.players.filter(
		(p) => p !== null
	).length;

	const isSoloGame = playerCount < 2;

	const isMyTurn =
		isGamePlaying &&
		currentPlayer.seat !== undefined &&
		isPlayerTurn(gameState, currentPlayer.seat);

	const isPlayerDead = currentPlayer.health < 1

	const isInputDisabled =
		!isMyTurn ||
		!isGamePlaying ||
		isPlayerDead ||
		isSubmitting;

	const isTimerPaused =
		isInputDisabled ||
		isPlayerDead ||
		isSubmitting ||
		!isGamePlaying;

	const [forceInputDisabled, setForceInputDisabled] = useState(false);

	logger.withMetadata({
		submitting: gameState.submitting,
		isSubmitting,
		isMyTurn,
		isInputDisabled,
		isTimerPaused,
		turn: gameState.turn,
		seat: currentPlayer.seat,
		status: gameState.status,
		health: currentPlayer.health,
		playerCount,
	}).debug("derived state");

	return {
		isSubmitting,
		isGamePlaying,
		isMyTurn,
		isPlayerDead,
		isInputDisabled,
		isTimerPaused,
		isSoloGame,
		playerCount,
		forceInputDisabled,
		setForceInputDisabled,
	};
}
