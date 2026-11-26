import { cn } from '@/lib/utils';

interface LtrFieldProps {
  as?: 'input' | 'span' | 'div';
  children?: React.ReactNode;
  className?: string;
  [key: string]: unknown;
}

export function LtrField({
  as: Tag = 'div',
  children,
  className,
  ...props
}: LtrFieldProps) {
  return (
    <Tag
      dir="ltr"
      className={cn('isolate', className)}
      style={{ unicodeBidi: 'isolate' }}
      {...(props as Record<string, unknown>)}
    >
      {children}
    </Tag>
  );
}
