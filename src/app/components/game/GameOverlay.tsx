"use client";

import { Files, isLoggingEnabled } from "@/lib/client/logging-manager";
import { gameStrings } from "@/lib/client/ui/game-strings";
import { GameStatus, Player, PlayersArray } from "@/shared/types";
import { getWinnerPlayer, isActivePlayer } from "@/shared/utils";
import { ConsoleTransport, LogLayer } from 'loglayer';
import { JSX, useCallback, useState } from "react";

const L: Files = "GameOverlay";
const logger = new LogLayer({
	transport: new ConsoleTransport({
		logger: console,
		enabled: isLoggingEnabled(L),
		appendObjectData: true
	})
}).withPrefix(L);

interface GameOverlayProps {
	status: GameStatus;
    players: PlayersArray;
	connectedPlayers: number;
	isHost?: boolean;
	host?: Player;
	onStartGame?: () => void;
	onBackToLobby?: () => void;
	isStartingGame?: boolean;
	isLeavingLobby?: boolean;
	roomId?: string;
	onRoleToggle?: (targetRole: "player" | "spectator", player?: Player) => void;
}

export default function GameOverlay({
	status,
	players,
	connectedPlayers,
	isHost = false,
	host,
	onStartGame,
	onBackToLobby,
	isStartingGame = false,
	isLeavingLobby = false,
	roomId,
	onRoleToggle,
}: GameOverlayProps) {
	const inviteUrl = roomId && typeof window !== "undefined" ? `${window.location.origin}/room/${roomId}` : null;

	const [copied, setCopied] = useState(false);
	const [hostPlaying, setHostPlaying] = useState(true);
	const [isToggling, setIsToggling] = useState(false);
	const [toggleError, setToggleError] = useState<string | null>(null);

    logger.info(`host: ${JSON.stringify(host)}`);

	const handleCopyLink = useCallback(() => {
		if (inviteUrl) {
			navigator.clipboard.writeText(inviteUrl).then(() => {
				setCopied(true);
				setTimeout(() => setCopied(false), 2000);
			}).catch(() => { });
		}
	}, [inviteUrl]);

	const mapping: { [key in GameStatus]: () => JSX.Element } = {
		waiting: waitingJsx,
		finished: finishedJsx,
		playing: () => <></>,
	};

	const spectatorJsx = <svg
		xmlns="http://www.w3.org/2000/svg"
		fill="none"
		viewBox="0 0 24 24"
		strokeWidth={1.5}
		stroke="currentColor"
		className="size-4 shrink-0"
	>
		<path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
		<path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
	</svg>;

	const playingJsx = <svg
		xmlns="http://www.w3.org/2000/svg"
		fill="none"
		viewBox="0 0 24 24"
		strokeWidth={1.5}
		stroke="currentColor"
		className="size-4 shrink-0"
	>
		<path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
	</svg>

	function toggleRole() {
		if (!isHost || isToggling || !roomId) return;

		const targetRole = hostPlaying ? "spectator" : "player";
		logger.debug(`targetRole: ${targetRole}, hostplaying?: ${hostPlaying}`);
		setIsToggling(true);
		setToggleError(null);
		setHostPlaying((prev) => !prev);

		fetch(`/api/rooms/${roomId}/toggle-role`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ targetRole }),
		})
			.then((res) => res.json())
			.then((data) => {
				if (!data.success) {
					setHostPlaying((prev) => !prev);
					setToggleError(data.reason ?? "Failed to toggle role");
				} else if (targetRole === "player" && data.player) {
					onRoleToggle?.("player", data.player);
				}
			})
			.catch(() => {
				setHostPlaying((prev) => !prev);
				setToggleError("Network error");
			})
			.finally(() => {
				setIsToggling(false);
			});
	}

    function winnerName() {
        const playersArray = players.filter(p => isActivePlayer(p));
        if (playersArray.length == 1) {
            return playersArray[0].name;
        } else {
            const winner = playersArray.find((p) => isActivePlayer(p) && p.health > 0);
            return winner ? winner.name : "Error with winnerName()";
        }
	}

	function waitingJsx() {
		if (isStartingGame) {
			return (
				<>
					<div className="app-spinner mb-4" aria-hidden />
					<p className="text-lg" style={{ color: "var(--b-fg)" }}>
						{gameStrings.startingGameOverlay}
					</p>
				</>
			);
		}

        const activePlayers = players.filter((p =>
            p !== null &&
            (
                isHost && host
                    ? p.seat !== host.seat
                    : true
            )
        )) as Player[];
		logger.info(`[players] ${JSON.stringify(players)}`);
		logger.info(`[active players] ${JSON.stringify(activePlayers)}`);
		logger.info(`[host] ${JSON.stringify(host)}`);

		return (
			<>
				<div className="app-spinner mb-4" aria-hidden />
				<p className="text-lg" style={{ color: "var(--b-fg)" }}>
					{gameStrings.waitingForGameToStart}
                </p>
                {
                    isHost && (
                        <p>You are the host: {hostPlaying ? "playing" : "spectating"}</p>
                    )
				}
				{inviteUrl && (
					<div className="mt-4 w-full max-w-xs">
						<p className="text-sm font-semibold mb-2" style={{ color: "var(--b-fg)" }}>
							Invite link
						</p>
						<button
							type="button"
							onClick={handleCopyLink}
							className="w-full text-left px-3 py-1.5 rounded text-sm truncate cursor-pointer flex items-center gap-2"
							style={{ backgroundColor: "var(--b-bg)", color: "var(--b-muted)" }}
							title="Click to copy invite link"
						>
							<span className="truncate">{inviteUrl}</span>
							<span
								className="shrink-0 text-xs font-medium transition-opacity duration-200"
								style={{
									color: copied ? "var(--b-accent, #22c55e)" : "var(--b-muted)",
									opacity: copied ? 1 : 0.6,
								}}
							>
								{copied ? "Copied!" : "Copy"}
							</span>
						</button>
					</div>
				)}
				<div className="mt-4 w-full max-w-xs">
					<p className="text-sm font-semibold mb-2" style={{ color: "var(--b-fg)" }}>
						Players ({activePlayers.length})
					</p>
					<ul className="space-y-1">
						{!!host && isHost && (
							<li
								className="flex items-center gap-2 px-3 py-1.5 rounded"
								style={{ backgroundColor: "var(--b-bg)", color: "var(--b-fg)" }}
							>
								<span className="w-2 h-2 rounded-full bg-green-500 shrink-0" />
								<span className="text-sm truncate">{host.name}</span>
								<div className="ml-auto border border-white">
									<button
										title="Switch to spectator"
										className="absolute -translate-1/2 cursor-pointer"
										disabled={isToggling}
										onClick={toggleRole}
									>
										{hostPlaying ? playingJsx : spectatorJsx}
									</button>
								</div>
							</li>
						)}
						{activePlayers.map((p, i) => {
							return (
								<li
									key={i}
									className="flex items-center gap-2 px-3 py-1.5 rounded"
									style={{ backgroundColor: "var(--b-bg)", color: "var(--b-fg)" }}
								>
									<span className="w-2 h-2 rounded-full bg-green-500 shrink-0" />
									<span className="text-sm truncate">{p.name}</span>
									{p.left && (
										<span className="text-xs ml-auto" style={{ color: "var(--b-muted)" }}>
											{gameStrings.playerLeft}
										</span>
									)}
								</li>
							);
						})}
						{/* {isHost && !hostIsPlaying && (
							<li
								className="flex items-center gap-2 px-3 py-1.5 rounded"
								style={{ backgroundColor: "var(--b-bg)", color: "var(--b-fg)" }}
							>
								<span className="w-2 h-2 rounded-full bg-gray-500 shrink-0" />
								<span className="text-sm truncate">{host!.name}</span>
								<div className="ml-auto border border-white">
									<button
										title="Join as player"
										className="absolute -translate-1/2 cursor-pointer"
										disabled={isToggling || connectedPlayers >= 4}
										onClick={toggleRole}
									>
										{hostPlaying ? playingJsx : spectatorJsx}
									</button>
								</div>
							</li>
						)} */}
					</ul>
					{toggleError && (
						<p className="text-xs mt-1" style={{ color: "var(--b-danger, #ef4444)" }}>
							{toggleError}
						</p>
					)}
				</div>
				{isHost && onStartGame && (
					<button
						type="button"
						className="btn-fsm mt-4"
						onClick={onStartGame}
						disabled={isStartingGame}
						aria-busy={isStartingGame}
					>
						{gameStrings.startGame}
					</button>
				)}
			</>
		);
	}

	function finishedJsx() {
		return (
			<>
				<div className="stats shadow">
					<div className="stat">
						<div className="stat-title">Winner is:</div>
						<div className="stat-value text-center"> {winnerName()} </div>
						<div className="stat-desc text-center text-lg">Well Done</div>
					</div>
				</div>
				{onBackToLobby && (
					<button
						type="button"
						className="btn-fsm mt-4 inline-flex items-center justify-center gap-2 min-w-[10rem]"
						onClick={onBackToLobby}
						disabled={isLeavingLobby}
						aria-busy={isLeavingLobby}
					>
						{isLeavingLobby && (
							<span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin shrink-0" />
						)}
						{isLeavingLobby ? gameStrings.leavingRoom : "Back to lobby"}
					</button>
				)}
			</>
		);
	}

	if (status === "playing") {
		return null;
	}

	return (
		<div
			className="fixed inset-0 flex justify-center items-center z-50 backdrop-blur-sm"
			style={{ backgroundColor: "var(--b-overlay)" }}
		>
			<div className="panel min-w-[20rem] min-h-[14rem]">
				<div className="flex flex-col items-center p-6">{mapping[status]()}</div>
			</div>
		</div>
	);
}
