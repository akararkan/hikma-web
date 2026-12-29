/* The shadcn/ui Table, for the admin console. `components/ui` has no table yet and stays as generated, so the
   same markup and data-slots live here until the primitive is added there (then this file is a re-export).
   Differences from the stock file: logical alignment (text-start), and `border-collapse` is written out because
   Tailwind's preflight — which normally sets it — is not loaded while the old sheets are still in the app. */
import { cn } from '@/lib/utils'

function Table({ className, containerClassName, ...props }) {
  return (
    <div data-slot="table-container" className={cn('relative w-full overflow-x-auto', containerClassName)}>
      <table data-slot="table" className={cn('w-full caption-bottom border-collapse text-sm', className)} {...props}/>
    </div>
  )
}

function TableHeader({ className, ...props }) {
  return <thead data-slot="table-header" className={cn('[&_tr]:border-b', className)} {...props}/>
}

function TableBody({ className, ...props }) {
  return <tbody data-slot="table-body" className={cn('[&_tr:last-child]:border-0', className)} {...props}/>
}

function TableRow({ className, ...props }) {
  return (
    <tr data-slot="table-row"
      className={cn('border-b border-separator transition-colors hover:bg-muted/50 data-[state=selected]:bg-accent/60', className)}
      {...props}/>
  )
}

function TableHead({ className, ...props }) {
  return (
    <th data-slot="table-head" scope="col"
      className={cn('h-10 px-3 text-start align-middle text-footnote font-medium whitespace-nowrap text-muted-foreground', className)}
      {...props}/>
  )
}

function TableCell({ className, ...props }) {
  return <td data-slot="table-cell" className={cn('px-3 py-2.5 align-middle', className)} {...props}/>
}

function TableCaption({ className, ...props }) {
  return <caption data-slot="table-caption" className={cn('mt-3 text-footnote text-muted-foreground', className)} {...props}/>
}

export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCaption }
