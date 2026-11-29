import { useEffect, useState } from "react";
import { ComboInput } from "@/components/common/ComboInput";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAppStore } from "@/store/AppStore";

/** Asks for one line of text (a group, a name, a note), or one of a list of choices (a dropdown). With `options`, the
 * text box has them in a dropdown to pick from or type a new one (ComboInput, as Add bookmark's group: user). */
export function PromptDialog() {
	const prompt = useAppStore((s) => s.prompt);
	const close = useAppStore((s) => s.ask);
	const [value, setValue] = useState("");

	useEffect(() => setValue(prompt?.value || prompt?.choices?.[0] || ""), [prompt]);
	if (!prompt) return null;
	// an empty answer is an answer (a debug mark's note is optional: OK did nothing without one, user); a dropdown
	// always has a choice, and an empty group or atlas name is refused by the app
	const ok = () => {
		close(null);
		prompt.onOk(value.trim());
	};

	return (
		<Dialog open onOpenChange={(open) => !open && close(null)}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>{prompt.title}</DialogTitle>
				</DialogHeader>
				<form
					className="flex flex-col gap-2"
					onSubmit={(e) => {
						e.preventDefault();
						ok();
					}}
				>
					<Label htmlFor="prompt-value">{prompt.label}</Label>
					{prompt.choices ? (
						<Select value={value} onValueChange={setValue}>
							<SelectTrigger id="prompt-value" className="w-full" autoFocus>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{prompt.choices.map((c) => (
									<SelectItem key={c} value={c}>
										{c}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					) : prompt.options ? (
						<ComboInput id="prompt-value" value={value} onChange={setValue} options={prompt.options} autoFocus />
					) : (
						<Input id="prompt-value" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
					)}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={() => close(null)}>
							Cancel
						</Button>
						<Button type="submit">OK</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
