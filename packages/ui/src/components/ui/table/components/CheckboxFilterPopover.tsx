import { useState } from 'react';

import { Button } from '../../button';
import { Checkbox } from '../../checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '../../popover';

interface CheckboxFilterPopoverProps {
	trigger: React.ReactNode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	options: string[];
	currentFilter: string[];
	onApply: (selected: string[]) => void;
	onReset: () => void;
}

function CheckboxFilterPopover({
	trigger,
	open,
	onOpenChange,
	options,
	currentFilter,
	onApply,
	onReset,
}: CheckboxFilterPopoverProps) {
	// Initialise from the current filter each time the popover mounts (i.e. opens).
	const [pending, setPending] = useState<string[]>(currentFilter ?? []);

	function toggle(option: string) {
		setPending((prev) =>
			prev.includes(option) ? prev.filter((currentOption) => currentOption !== option) : [...prev, option],
		);
	}

	return (
		<Popover open={open} onOpenChange={onOpenChange}>
			<PopoverTrigger asChild>{trigger}</PopoverTrigger>
			<PopoverContent align="center" className="bg-popover">
				<ul className="space-y-2 mb-3">
					{options.map((option) => (
						<li key={option}>
							<label className="flex items-center gap-2 text-sm cursor-pointer select-none">
								<Checkbox checked={pending.includes(option)} onCheckedChange={() => toggle(option)} />
								{option}
							</label>
						</li>
					))}
				</ul>
				<div className="flex justify-between gap-2 pt-2 border-t border-border">
					<Button
						variant="secondary"
						className="flex-1"
						onClick={() => {
							setPending([]);
							onReset();
						}}
					>
						Reset
					</Button>
					<Button variant="default" className="flex-1 h-10" onClick={() => onApply(pending)}>
						OK
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	);
}
export default CheckboxFilterPopover;
