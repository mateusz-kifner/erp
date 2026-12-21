// Ported 1:1 from the legacy app (src/types/ListItemProps.ts).
// The email list items need it; the other ported pages inline their
// props instead.
export interface ListItemProps<T> {
  onChange?: (item: Partial<T>) => void;
  value: Partial<T>;
  active?: boolean;
  disabled?: boolean;
}