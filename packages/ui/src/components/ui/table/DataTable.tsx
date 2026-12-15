import {
	columnFilteringFeature,
	ColumnFiltersState,
	createColumnHelper,
	rowPaginationFeature,
	rowSortingFeature,
	SortingState,
	tableFeatures,
	useTable,
} from '@tanstack/react-table';
import { cn } from 'cn';
import { ArrowUpDown, Funnel } from 'lucide-react';
import { useMemo, useState } from 'react';

import CheckboxFilterPopover from './components/CheckboxFilterPopover';

/**
 * Simplified column definition that consumers provide.
 * Internally the component converts these to react-table `ColumnDef` objects.
 */
export interface DataTableColumnDef<TData extends object> {
	accessorKey: keyof TData & string;
	id?: string;
	header: string;
	enableSorting?: boolean;
	enableMultiSort?: boolean;
	enableColumnFilter?: boolean;
	cell?: (value: TData[keyof TData & string], row: TData) => React.ReactNode;
	filterOptions?: string[];
}

export interface DataTableProps<TData extends object> {
	columns: DataTableColumnDef<TData>[];
	data: TData[];
	initialPageSize?: number;
	manualSorting?: boolean;
	onSortingChange?: (sorting: SortingState) => void;
	onColumnFiltersChange?: (filters: ColumnFiltersState) => void;
}

const _tableFeatures = tableFeatures({
	rowSortingFeature,
	columnFilteringFeature,
	rowPaginationFeature,
});

/**
 *
 * DataTable
 *
 * A generic, dynamic, controlled table component.
 *
 * @example
 * ```tsx
 * interface Product { id: number; name: string; price: number; category: string }
 *
 * const columns: DataTableColumnDef<Product>[] = [
 *   { accessorKey: 'id',       header: 'ID',       enableSorting: false },
 *   { accessorKey: 'name',     header: 'Name' },
 *   { accessorKey: 'price',    header: 'Price',    cell: (v) => `$${v}` },
 *   { accessorKey: 'category', header: 'Category', filterOptions: ['Electronics', 'Clothing'] },
 * ];
 *
 * <DataTable columns={columns} data={products} onSortingChange={setSortQuery} />
 * ```
 */
export function DataTable<TData extends object>({
	columns: userColumns,
	data,
	initialPageSize = 20,
	manualSorting = false,
	onSortingChange,
	onColumnFiltersChange,
}: DataTableProps<TData>) {
	const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
	const [sorting, setSorting] = useState<SortingState>([]);
	// Only one filter popover open at a time; tracks the column id or null.
	const [openFilterColumn, setOpenFilterColumn] = useState<string | null>(null);

	// Build a column helper typed to TData.
	// createColumnHelper is cheap – useMemo prevents unnecessary recreation on rerenders.
	const columnHelper = useMemo(() => createColumnHelper<typeof _tableFeatures, TData>(), []);

	// Convert consumer-facing column definitions to react-table ColumnDefs.
	const tableColumns = useMemo(
		() =>
			columnHelper.columns(
				userColumns.map((col) => {
					const hasFilterOptions = Array.isArray(col.filterOptions) && col.filterOptions.length > 0;
					const renderCell = col.cell;

					return columnHelper.accessor(
						// NOTE: TypeScript cannot narrow `keyof TData & string` to the
						// exact literal that `accessor` expects in the generic map context.
						col.accessorKey as Parameters<typeof columnHelper.accessor>[0],
						{
							...(col.id && { id: col.id }),
							header: col.header,
							enableSorting: col.enableSorting,
							enableMultiSort: col.enableMultiSort,
							enableColumnFilter: col.enableColumnFilter ?? hasFilterOptions,
							...(renderCell && {
								cell: ({ getValue, row }) => renderCell(getValue() as TData[keyof TData & string], row.original),
							}),
						},
					);
				}),
			),
		[columnHelper, userColumns],
	);

	// Merge internal state update with optional external callback.
	function handleSortingChange(sorter: SortingState | ((prev: SortingState) => SortingState)) {
		const next = typeof sorter === 'function' ? sorter(sorting) : sorter;
		setSorting(next);
		onSortingChange?.(next);
	}

	function handleColumnFiltersChange(
		filterer: ColumnFiltersState | ((prev: ColumnFiltersState) => ColumnFiltersState),
	) {
		const next = typeof filterer === 'function' ? filterer(columnFilters) : filterer;
		setColumnFilters(next);
		onColumnFiltersChange?.(next);
	}

	const table = useTable({
		features: _tableFeatures,
		columns: tableColumns,
		data,
		manualSorting,
		onSortingChange: handleSortingChange,
		onColumnFiltersChange: handleColumnFiltersChange,
		state: {
			sorting,
			columnFilters,
		},
		initialState: {
			pagination: { pageIndex: 0, pageSize: initialPageSize },
		},
	});

	// Pre-build a lookup of columnId -> filterOptions for O(1) header render access.
	const filterOptionsMap = useMemo(() => {
		const map: Record<string, string[]> = {};
		for (const col of userColumns) {
			if (col.filterOptions?.length) {
				map[col.id ?? col.accessorKey] = col.filterOptions;
			}
		}
		return map;
	}, [userColumns]);

	return (
		<div className="flex flex-col gap-4">
			<div className="overflow-x-auto rounded border border-gray-200">
				<table className="w-full text-sm border-collapse">
					<thead className="bg-[#FAFAFA] border-b border-gray-200">
						{table.getHeaderGroups().map((headerGroup) => (
							<tr key={headerGroup.id}>
								{headerGroup.headers.map((header) => {
									const canSort = header.column.getCanSort();
									const colId = header.column.id;
									const filterOptions = filterOptionsMap[colId];
									const hasFilter = Array.isArray(filterOptions) && filterOptions.length > 0;
									const rawFilter = columnFilters.find((filter) => filter.id === colId)?.value;
									const currentFilter = Array.isArray(rawFilter) ? rawFilter : [];

									return (
										<th key={header.id} className="pl-2 pr-4 py-3 text-left font-semibold whitespace-nowrap">
											<div className="flex items-center gap-1 w-full">
												{canSort ? (
													<button
														className="flex items-center justify-between w-full gap-0.5 hover:text-gray-900 transition-colors cursor-pointer"
														onClick={header.column.getToggleSortingHandler()}
													>
														<table.FlexRender header={header} />
														<ArrowUpDown size={12} />
													</button>
												) : (
													<table.FlexRender header={header} />
												)}

												{hasFilter && (
													<CheckboxFilterPopover
														open={openFilterColumn === colId}
														onOpenChange={(isOpen) => setOpenFilterColumn(isOpen ? colId : null)}
														trigger={
															<button
																aria-label={`Filter by ${header.column.id}`}
																className={cn('p-0.5 rounded hover:bg-gray-100 transition-colors cursor-pointer')}
																onClick={() => setOpenFilterColumn(colId)}
															>
																<Funnel size={12} />
															</button>
														}
														options={filterOptions}
														currentFilter={currentFilter}
														onApply={(selected) => {
															header.column.setFilterValue(selected.length > 0 ? selected : undefined);
															setOpenFilterColumn(null);
														}}
														onReset={() => {
															header.column.setFilterValue(undefined);
															setOpenFilterColumn(null);
														}}
													/>
												)}
											</div>
										</th>
									);
								})}
							</tr>
						))}
					</thead>
					<tbody>
						{table.getRowModel().rows.map((row) => (
							<tr key={row.id} className="border-b border-gray-100 last:border-0">
								{row.getAllCells().map((cell) => (
									<td key={cell.id} className="pl-2 py-3 text-black/80">
										<table.FlexRender cell={cell} />
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
}
