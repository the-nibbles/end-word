"use client";

import { motion, AnimatePresence } from "framer-motion";
import { useEffect, useRef } from "react";
import { EMOTE_OPTIONS, emoteSrc } from "@/shared/emote";
import Image from 'next/image'

export interface EmotePickerProps {
	open: boolean;
	onSelect: (value: string) => void;
	onClose: () => void;
	anchorRef: React.RefObject<HTMLElement | null>;
}

export default function EmotePicker({
	open,
	onSelect,
	onClose,
	anchorRef,
}: EmotePickerProps) {
	const pickerRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!open) return;

		const handleClickOutside = (e: MouseEvent) => {
			const target = e.target as Node;

			if (
				pickerRef.current?.contains(target) ||
				anchorRef.current?.contains(target)
			) {
				return;
			}

			onClose();
		};

		const handleEscape = (e: KeyboardEvent) => {
			if (e.key === "Escape") onClose();
		};

		document.addEventListener("mousedown", handleClickOutside);
		document.addEventListener("keydown", handleEscape);

		return () => {
			document.removeEventListener("mousedown", handleClickOutside);
			document.removeEventListener("keydown", handleEscape);
		};
	}, [open, onClose, anchorRef]);

	return (
		<AnimatePresence>
			{open && (
				<motion.div
					ref={pickerRef}
					className="absolute left-1/2 bottom-full mb-2 -translate-x-1/2 z-50"
					initial={{ opacity: 0, scale: 0.85, y: 8 }}
					animate={{ opacity: 1, scale: 1, y: 0 }}
					exit={{ opacity: 0, scale: 0.85, y: 8 }}
					transition={{ duration: 0.18, ease: "easeOut" }}
				>
					<div className="bg-(--b-surface) border border-(--b-surface-border) rounded-2xl shadow-(--b-shadow-elevated) p-2">
						<div className="grid grid-cols-[repeat(4,max-content)]  gap-1">
							{EMOTE_OPTIONS.map((emo) => (
								<button
									key={emo.value}
									type="button"
									className="flex relative items-center justify-center rounded-xl border-none bg-transparent cursor-pointer p-1.5 transition duration-100 enabled:hover:bg-(--b-accent-muted) enabled:hover:scale-[1.08] enabled:active:scale-95"
									onClick={() => onSelect(emo.value)}
									title={emo.label}
									aria-label={emo.label}
								>
									<Image
										src={emoteSrc(emo.value)}
										preload={true}
										alt={emo.label}
										width={116}
										height={116}
										className="md:w-40 w-16 h-auto select-none pointer-events-none"
									/>
								</button>
							))}
						</div>
					</div>
				</motion.div>
			)}
		</AnimatePresence>
	);
}