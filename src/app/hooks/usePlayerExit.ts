"use client";

import { playerExitApi } from "@/lib/client/api/room";
import { gameStrings } from "@/lib/client/ui/game-strings";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ConsoleTransport, LogLayer } from 'loglayer';
import { Files, isLoggingEnabled } from "@/lib/client/logging-manager";

const L: Files = "usePlayerExit";
const logger = new LogLayer({
	transport: new ConsoleTransport({
		logger: console,
		enabled: isLoggingEnabled(L),
		appendObjectData: true
	})
}).withPrefix(L)

const pendingExits = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleExit(roomId: string, delayMs: number): void {
	cancelExit(roomId);
	pendingExits.set(
		roomId,
		setTimeout(() => {
			pendingExits.delete(roomId);
			logger.withMetadata({ roomId }).info("delayed exit executing");
			void playerExitApi(roomId, "LEAVE");
		}, delayMs),
	);
}

function cancelExit(roomId: string): void {
	const existing = pendingExits.get(roomId);
	if (existing) {
		clearTimeout(existing);
		pendingExits.delete(roomId);
		logger.withMetadata({ roomId }).debug("cancelled pending exit");
	}
}

type UsePlayerExitOptions = {
	roomId: string;
	isHost: boolean;
	debounceMs?: number;
};

export function usePlayerExit({
	roomId,
	isHost,
	debounceMs = 100,
}: UsePlayerExitOptions) {
	const router = useRouter();
	const [isExiting, setIsExiting] = useState(false);
	const [roomClosedMessage, setRoomClosedMessage] = useState<string | null>(null);
	const exitingRef = useRef(false);
	const roomIdRef = useRef(roomId);

	useEffect(() => {
		roomIdRef.current = roomId;
	}, [roomId]);

	const exitGame = useCallback(async () => {
		if (exitingRef.current) {
			logger.debug("exitGame blocked (already exiting)");
			return;
		}
		exitingRef.current = true;
		setIsExiting(true);
		logger.withMetadata({ roomId }).info("exitGame");
		try {
			await playerExitApi(roomId, "LEAVE");
		} catch {
			logger.withMetadata({ roomId }).warn("exitGame API call failed");
		}
		router.push("/lobby");
	}, [roomId, router]);

	const onRoomClosed = useCallback(() => {
		logger.withMetadata({ roomId, isHost }).info("onRoomClosed");
		if (isHost) {
			router.push("/lobby");
			return;
		}
		setRoomClosedMessage(gameStrings.hostLeftTheRoom);
	}, [roomId, isHost, router]);

	useEffect(() => {
		if (!roomClosedMessage) return;
		logger.info("room closed, scheduling redirect");
		const timeout = setTimeout(() => router.push("/lobby"), 2500);
		return () => clearTimeout(timeout);
	}, [roomClosedMessage, router]);

	useEffect(() => {
		const leaveOnUnload = () => {
			logger.withMetadata({ roomId }).info("pagehide: exiting room");
			void playerExitApi(roomId, "LEAVE");
		};

		window.addEventListener("pagehide", leaveOnUnload);
		return () => {
			logger.debug("removing pagehide listener");
			window.removeEventListener("pagehide", leaveOnUnload);
		};
	}, [roomId]);

	useEffect(() => {
		cancelExit(roomId);
	}, [roomId]);

	useEffect(() => {
		return () => {
			logger.withMetadata({ roomId: roomIdRef.current }).debug("scheduling delayed exit (Strict Mode debounce)");
			scheduleExit(roomIdRef.current, debounceMs);
		};
	}, [debounceMs]);

	return { exitGame, isExiting, onRoomClosed, roomClosedMessage };
}
