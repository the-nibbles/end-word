import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PlayerCard from "@/app/components/game/PlayerCard";
import type { Countdown } from "@/app/hooks/useCountdown";
import { createTestPlayer } from "./GameState.test-helpers";

function makeTimer(isPaused: boolean): Countdown {
	return {
		remainingSeconds: 10,
		remainingMilliSeconds: 10_000,
		duration: 15,
		isPaused,
		start: () => {},
		pause: () => {},
		reset: () => {},
	};
}

function renderTimerBar(timer?: Countdown): HTMLElement | null {
	const { container } = render(
		<PlayerCard
			player={createTestPlayer("P1", 0)}
			turn
			compact
			timeRemaining={10}
			timerDuration={15}
			timer={timer}
		/>,
	);
	return container.querySelector<HTMLElement>("[style*='shrink-width']");
}

describe("PlayerCard timer bar", () => {
	it("pauses the animation when the countdown is paused", () => {
		expect(renderTimerBar(makeTimer(true))?.style.animationPlayState).toBe("paused");
	});

	it("runs the animation when the countdown is running", () => {
		expect(renderTimerBar(makeTimer(false))?.style.animationPlayState).toBe("running");
	});

	it("runs the animation when no countdown is passed", () => {
		expect(renderTimerBar()?.style.animationPlayState).toBe("running");
	});
});
