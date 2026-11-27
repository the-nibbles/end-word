"use client";

import { useEffect, useState } from "react";
import { IconSun, IconMoon } from "@/app/components/icons";

export function ThemeToggle({
    className,
    style,
}: {
    className?: string;
    style?: React.CSSProperties;
}) {
    const [theme, setTheme] = useState<"light" | "dark">(() => {
        if (typeof window === "undefined") {
            return "dark";
        }

        const savedTheme = localStorage.getItem("theme");

        return savedTheme === "light" || savedTheme === "dark"
            ? savedTheme
            : "dark";
    });

    useEffect(() => {
        document.documentElement.dataset.theme = theme;
        localStorage.setItem("theme", theme);
    }, [theme]);

    const toggleTheme = () => {
        setTheme((current) => (current === "dark" ? "light" : "dark"));
    };

    const Icon = theme === "dark" ? IconSun : IconMoon;

    return (
        <button
            onClick={toggleTheme}
            className={`flex size-11 items-center justify-center rounded-xl border transition-colors duration-150 ${className ?? ""}`}
            style={{
                background: "var(--b-surface)",
                borderColor: "var(--b-surface-border)",
                color: "var(--b-fg)",
                boxShadow: "var(--b-shadow-card)",
                ...style,
            }}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
        >
            <Icon className="size-5" stroke="currentColor" />
        </button>
    );
}