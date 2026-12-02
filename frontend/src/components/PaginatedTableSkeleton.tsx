import { Skeleton } from '@/components/ui/skeleton';
import { TableCell, TableRow } from '@/components/ui/table';

export interface PaginatedTableSkeletonProps {
  rows?: number;
  columns?: number;
}

/** Skeleton rows for paginated tables while data is loading or refetching. */
export function PaginatedTableSkeleton({
  rows = 8,
  columns = 6,
}: PaginatedTableSkeletonProps) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <TableRow key={rowIndex} className="pointer-events-none">
          {Array.from({ length: columns }).map((_, colIndex) => (
            <TableCell key={colIndex}>
              <Skeleton
                className={`h-4 ${colIndex === 0 ? 'w-3/4' : 'w-full'}`}
              />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}
