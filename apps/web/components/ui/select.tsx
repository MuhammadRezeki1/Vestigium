import * as React from 'react';
import { cn } from './button';
import { ChevronDown } from 'lucide-react';

interface SelectProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: string;
  onValueChange?: (value: string) => void;
  defaultValue?: string;
}

const SelectContext = React.createContext<{
  value?: string;
  onValueChange?: (value: string) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
}>({} as any);

const Select = React.forwardRef<HTMLDivElement, SelectProps>(
  ({ className, value, onValueChange, defaultValue, children, ...props }, ref) => {
    const [open, setOpen] = React.useState(false);
    const [selectedValue, setSelectedValue] = React.useState(defaultValue || value);

    React.useEffect(() => {
      if (value !== undefined) {
        setSelectedValue(value);
      }
    }, [value]);

    const handleValueChange = (newValue: string) => {
      setSelectedValue(newValue);
      setOpen(false);
      onValueChange?.(newValue);
    };

    return (
      <SelectContext.Provider value={{ value: selectedValue, onValueChange: handleValueChange, open, setOpen }}>
        <div ref={ref} className={cn('relative', className)} {...props}>
          {children}
        </div>
      </SelectContext.Provider>
    );
  }
);
Select.displayName = 'Select';

const SelectTrigger = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
  ({ className, children, ...props }, ref) => {
    const { open, setOpen, value } = React.useContext(SelectContext);

    return (
      <button
        ref={ref}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls="select-listbox"
        aria-haspopup="listbox"
        onClick={() => setOpen(!open)}
        className={cn(
          'inline-flex items-center justify-between whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 select-none cursor-pointer bg-slate-800 border border-slate-600 text-slate-200 hover:bg-slate-700 h-9 px-3 py-2',
          className
        )}
        {...props}
      >
        {children || <SelectValue />}
        <ChevronDown className={`w-4 h-4 ml-2 opacity-50 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
    );
  }
);
SelectTrigger.displayName = 'SelectTrigger';

const SelectContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => {
    const { open, setOpen } = React.useContext(SelectContext);

    if (!open) return null;

    return (
      <div
        ref={ref}
        role="listbox"
        id="select-listbox"
        className={cn(
          'absolute z-50 min-w-[8rem] bg-slate-800 rounded-md shadow-lg border border-slate-600 p-1 mt-1',
          className
        )}
        onClick={(e) => e.stopPropagation()}
        {...props}
      >
        {children}
      </div>
    );
  }
);
SelectContent.displayName = 'SelectContent';

interface SelectItemProps extends React.HTMLAttributes<HTMLDivElement> {
  value: string;
}

const SelectItem = React.forwardRef<HTMLDivElement, SelectItemProps>(
  ({ className, children, value, ...props }, ref) => {
    const { onValueChange, value: selectedValue } = React.useContext(SelectContext);

    return (
      <div
        ref={ref}
        role="option"
        aria-selected={selectedValue === value}
        tabIndex={0}
        onClick={() => onValueChange?.(value)}
        className={cn(
          'relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm text-slate-200 outline-none transition-colors hover:bg-slate-700 hover:text-slate-100 focus:bg-slate-700 focus:text-slate-100',
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);
SelectItem.displayName = 'SelectItem';

const SelectValue = React.forwardRef<HTMLSpanElement, React.HTMLAttributes<HTMLSpanElement>>(
  ({ className, ...props }, ref) => {
    const { value, onValueChange } = React.useContext(SelectContext);
    const selectedItem = React.Children.toArray(props.children)?.find(
      (child) => React.isValidElement(child) && (child.props as any)?.value === value
    );

    return (
      <span ref={ref} className={cn('', className)} {...props}>
        {selectedItem || props.children || value || 'Pilih...'}
      </span>
    );
  }
);
SelectValue.displayName = 'SelectValue';

export { Select, SelectTrigger, SelectContent, SelectItem, SelectValue };


