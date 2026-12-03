import { ChevronDownIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";

interface Props {
	id?: string;
	value: string;
	onChange: (value: string) => void;
	options: string[];
	placeholder?: string;
	autoFocus?: boolean;
}

/**
 * A text box with a dropdown of choices, like the old window's combobox (user: the bookmark group was a plain
 * text box): pick one from the list, or type a new one. Typing narrows the list. Open, the list takes the next Esc and
 * a press anywhere else first, closing (user: in Bookmark all, Esc closed the whole dialog): it hears them on the
 * window as they start, before the dialog it is in does, marks the Esc used, and stops a press outside that dialog
 * (which would close it). The dialog knew about the list before (self review).
 */
export function ComboInput({ id, value, onChange, options, placeholder, autoFocus }: Props) {
	const [open, setOpen] = useState(false);
	const [typed, setTyped] = useState(false);
	const box = useRef<HTMLDivElement>(null);

	const q = value.trim().toLowerCase();
	const shown = typed && q ? options.filter((o) => o.toLowerCase().includes(q)) : options;
	const listed = open && shown.length > 0;

	useEffect(() => {
		if (!listed) return;
		const key = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.preventDefault(); // (used: the dialog and the map leave it)
			setOpen(false);
		};
		const press = (e: PointerEvent) => {
			const at = e.target as Node;
			if (box.current?.contains(at)) return;
			setOpen(false);
			const layer = box.current?.closest("[role='dialog']");
			if (layer && !layer.contains(at)) {
				e.preventDefault();
				e.stopPropagation();
			}
		};
		window.addEventListener("keydown", key, true);
		window.addEventListener("pointerdown", press, true);
		return () => {
			window.removeEventListener("keydown", key, true);
			window.removeEventListener("pointerdown", press, true);
		};
	}, [listed]);

	return (
		<div ref={box} className="relative">
			<Input
				id={id}
				value={value}
				placeholder={placeholder}
				autoFocus={autoFocus}
				autoComplete="off"
				onChange={(e) => {
					onChange(e.target.value);
					setTyped(true);
					setOpen(true);
				}}
				onKeyDown={(e) => {
					if (e.key === "ArrowDown") {
						setTyped(false);
						setOpen(true);
					}
				}}
				className="pr-8"
			/>
			<button
				type="button"
				aria-label="Show the choices"
				onClick={() => {
					setTyped(false);
					setOpen(!open);
				}}
				className="absolute top-1.5 right-1.5 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
			>
				<ChevronDownIcon className="size-4" />
			</button>
			{listed && (
				<ul className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto poe-panel poe-panel-sm py-1 shadow-lg">
					{shown.map((o) => (
						<li key={o}>
							<button
								type="button"
								className={`w-full truncate px-2.5 py-1 text-left text-sm hover:bg-accent ${o === value ? "text-gold" : ""}`}
								onClick={() => {
									onChange(o);
									setOpen(false);
								}}
							>
								{o}
							</button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
