"use client";

export interface EmoteButtonProps {
	onClick: () => void;
	disabled: boolean;
	buttonRef: React.RefObject<HTMLButtonElement | null>;
}

export default function EmoteButton({ onClick, disabled, buttonRef }: EmoteButtonProps) {
	return (
		<button
			ref={buttonRef}
			type="button"
			className="flex items-center justify-center w-10 h-10 rounded-full border border-[var(--b-line)] bg-[var(--b-surface)] cursor-pointer transition duration-150 enabled:hover:bg-[var(--b-accent-muted)] enabled:hover:border-[var(--b-accent)] enabled:active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
			onClick={onClick}
			disabled={disabled}
			aria-label="Open emote picker"
			title="Send emote"
		>
			<svg
				className="w-5 h-5 select-none pointer-events-none"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
				strokeLinejoin="round"
			>
				<circle cx="12" cy="12" r="10" />
				<circle cx="9" cy="9" r="1.5" fill="currentColor" stroke="none" />
				<circle cx="15" cy="9" r="1.5" fill="currentColor" stroke="none" />
				<path d="M8 14c0 0 1.5 3 4 3s4-3 4-3" />
			</svg>
		</button>
	);
}
