'use client';

import React from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { Button } from './button';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

export interface PaginationProps {
  totalItems: number;
  itemsPerPage: number;
  currentPage: number;
  onPageChange?: (page: number) => void;
  className?: string;
  showPageNumbers?: boolean;
  pageRange?: number;
}

export function Pagination({
  totalItems,
  itemsPerPage,
  currentPage,
  onPageChange,
  className = '',
  showPageNumbers = true,
  pageRange = 3,
}: PaginationProps) {
  const router = useRouter();
  const pathname = usePathname();

  const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));
  
  if (totalPages <= 1 && totalItems <= itemsPerPage) return null;

  const handlePageChange = (page: number) => {
    if (page < 1 || page > totalPages) return;
    
    if (onPageChange) {
      onPageChange(page);
    } else if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      params.set('page', page.toString());
      router.push(`${pathname || window.location.pathname}?${params.toString()}`);
    }
  };

  // Generate page numbers
  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    const halfRange = Math.floor(pageRange / 2);
    let start = Math.max(1, currentPage - halfRange);
    let end = Math.min(totalPages, currentPage + halfRange);

    if (start > 1) {
      pages.push(1);
      if (start > 2) pages.push('...');
    }

    for (let i = start; i <= end; i++) {
      pages.push(i);
    }

    if (end < totalPages) {
      if (end < totalPages - 1) pages.push('...');
      pages.push(totalPages);
    }

    return pages;
  };

  const pageNumbers = getPageNumbers();

  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-800 bg-slate-900/60 rounded-b-xl ${className}`}>
      <div className="text-xs text-slate-400">
        Menampilkan <span className="font-semibold text-slate-200">{(currentPage - 1) * itemsPerPage + 1}</span> - <span className="font-semibold text-slate-200">{Math.min(currentPage * itemsPerPage, totalItems)}</span> dari <span className="font-semibold text-amber-400">{totalItems}</span> data
      </div>

      <div className="flex items-center space-x-1.5">
        <Button
          variant="outline"
          size="sm"
          onClick={() => handlePageChange(1)}
          disabled={currentPage === 1}
          className="h-8 w-8 p-0 border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30"
          title="Halaman Pertama"
        >
          <ChevronsLeft className="w-4 h-4" />
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => handlePageChange(currentPage - 1)}
          disabled={currentPage === 1}
          className="h-8 w-8 p-0 border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30"
          title="Halaman Sebelumnya"
        >
          <ChevronLeft className="w-4 h-4" />
        </Button>

        {showPageNumbers && (
          <div className="flex items-center space-x-1">
            {pageNumbers.map((page, index) =>
              typeof page === 'number' ? (
                <Button
                  key={index}
                  variant={currentPage === page ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => handlePageChange(page)}
                  className={`h-8 min-w-[32px] px-2 text-xs font-semibold ${
                    currentPage === page
                      ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300'
                  }`}
                >
                  {page}
                </Button>
              ) : (
                <span key={index} className="h-8 w-6 flex items-center justify-center text-slate-500 text-xs">
                  {page}
                </span>
              )
            )}
          </div>
        )}

        <Button
          variant="outline"
          size="sm"
          onClick={() => handlePageChange(currentPage + 1)}
          disabled={currentPage === totalPages}
          className="h-8 w-8 p-0 border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30"
          title="Halaman Berikutnya"
        >
          <ChevronRight className="w-4 h-4" />
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => handlePageChange(totalPages)}
          disabled={currentPage === totalPages}
          className="h-8 w-8 p-0 border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30"
          title="Halaman Terakhir"
        >
          <ChevronsRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}

// Reusable hook for easy in-memory or server-side pagination
export interface UsePaginationReturn<T> {
  data: T[];
  pagination: {
    page: number;
    itemsPerPage: number;
    totalItems: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
  setPage: (page: number) => void;
  setItemsPerPage: (itemsPerPage: number) => void;
}

export function usePagination<T>(
  items: T[],
  initialItemsPerPage: number = 8
): UsePaginationReturn<T> {
  const [page, setPage] = React.useState(1);
  const [itemsPerPage, setItemsPerPage] = React.useState(initialItemsPerPage);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));

  // Reset to page 1 if totalItems drops
  React.useEffect(() => {
    if (page > totalPages) {
      setPage(1);
    }
  }, [totalItems, totalPages, page]);

  const startIndex = (page - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage, totalItems);

  const paginatedData = React.useMemo(() => {
    return items.slice(startIndex, endIndex);
  }, [items, startIndex, endIndex]);

  return {
    data: paginatedData,
    pagination: {
      page,
      itemsPerPage,
      totalItems,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
    setPage,
    setItemsPerPage,
  };
}
