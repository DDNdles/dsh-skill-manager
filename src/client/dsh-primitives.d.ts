declare module '@deepseek-ai/dsh-client-ui-primitives' {
  import type {
    ButtonHTMLAttributes,
    InputHTMLAttributes,
    KeyboardEventHandler,
    ReactNode,
    Ref,
  } from 'react';

  export interface IconProps {
    size?: number;
    className?: string;
    'aria-hidden'?: boolean | 'true' | 'false';
  }

  export type IconComponent = (props: IconProps) => ReactNode;

  export const IconSkillOutlineMedium: IconComponent;
  export const IconSkillOutlineRegular: IconComponent;
  export const IconApiOutlineMedium: IconComponent;
  export const IconApiOutlineRegular: IconComponent;
  export const IconChevronDownOutlineRegular: IconComponent;
  export const IconChevronRightOutlineRegular: IconComponent;
  export const IconPlusOutlineRegular: IconComponent;
  export const IconRefreshOutlineRegular: IconComponent;
  export const IconSearchOutlineRegular: IconComponent;
  export const IconTrashOutlineRegular: IconComponent;
  export const IconEditOutlineRegular: IconComponent;
  export const IconUploadOutlineRegular: IconComponent;
  export const IconFolderOpenOutlineRegular: IconComponent;
  export const IconCheckCircleOutlineRegular: IconComponent;
  export const IconWarningOutlineRegular: IconComponent;
  export const IconLoadingOutlineRegular: IconComponent;
  export const IconPlayOutlineRegular: IconComponent;
  export const IconInfoOutlineRegular: IconComponent;
  export const IconEllipsisOutlineRegular: IconComponent;
  export const IconProjectAddOutlineRegular: IconComponent;
  export const IconLinkOutlineRegular: IconComponent;
  export const IconGlobeOutlineRegular: IconComponent;

  export interface SwitchProps {
    checked: boolean;
    onChange: (next: boolean) => void;
    label: string;
    disabled?: boolean;
    title?: string;
    className?: string;
  }
  export function Switch(props: SwitchProps): ReactNode;

  export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
    variant?: 'primary' | 'outline' | 'ghost' | 'danger';
    size?: 'sm' | 'md';
    icon?: ReactNode;
    ref?: Ref<HTMLButtonElement>;
  }
  export function Button(props: ButtonProps): ReactNode;

  export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
    icon?: ReactNode;
    ref?: Ref<HTMLInputElement>;
  }
  export function Input(props: InputProps): ReactNode;

  export interface MenuItemOption {
    id: string;
    label: string;
    description?: string;
    disabled?: boolean;
    danger?: boolean;
    icon?: ReactNode;
  }

  export interface MenuProps {
    open: boolean;
    anchor?: ReactNode;
    items?: readonly MenuItemOption[];
    children?: ReactNode;
    selectedId?: string;
    onSelect?: (id: string) => void;
    onClose: () => void;
    align?: 'start' | 'end' | 'center';
    side?: 'top' | 'bottom';
    portal?: boolean;
    dense?: boolean;
    compact?: boolean;
    autoFocus?: boolean;
    minWidthFromAnchor?: boolean;
    className?: string;
    listClassName?: string;
  }
  export function Menu(props: MenuProps): ReactNode;

  export interface MenuItemButtonProps {
    icon?: ReactNode;
    disabled?: boolean;
    danger?: boolean;
    selected?: boolean;
    onSelect?: () => void;
    children?: ReactNode;
    className?: string;
  }
  export function MenuItemButton(props: MenuItemButtonProps): ReactNode;

  export interface ModalProps {
    open: boolean;
    onClose: () => void;
    title: ReactNode;
    closeLabel: string;
    description?: ReactNode;
    children?: ReactNode;
    footer?: ReactNode;
    className?: string;
    contentClassName?: string;
    onKeyDownCapture?: KeyboardEventHandler<HTMLDivElement>;
    tone?: 'default' | 'warning' | 'danger';
  }
  export function Modal(props: ModalProps): ReactNode;

  export interface SegmentedOption<T extends string = string> {
    value: T;
    label: string;
    disabled?: boolean;
    title?: string;
  }

  export interface SegmentedControlProps<T extends string = string> {
    id?: string;
    value: T;
    options: readonly SegmentedOption<T>[];
    onChange: (next: T) => void;
    label: string;
    disabled?: boolean;
    className?: string;
  }
  export function SegmentedControl<T extends string = string>(props: SegmentedControlProps<T>): ReactNode;

  export type StateDotState = 'idle' | 'ongoing' | 'done' | 'error';
  export interface StateDotProps {
    state: StateDotState;
    size?: number;
    className?: string;
  }
  export function StateDot(props: StateDotProps): ReactNode;

  export interface TagProps {
    tone?: 'outline' | 'danger' | 'neutral' | 'success' | 'warning';
    className?: string;
    children?: ReactNode;
  }
  export function Tag(props: TagProps): ReactNode;

  export interface ToastProps {
    text: string;
    tone?: 'default' | 'success' | 'error' | 'warning';
    icon?: ReactNode;
    holdMs?: number;
    onDone?: () => void;
  }
  export function Toast(props: ToastProps): ReactNode;

  export interface TooltipProps {
    label: string;
    side?: 'top' | 'bottom' | 'left' | 'right';
    delayMs?: number;
    focusDelayMs?: number;
    portal?: boolean;
    disabled?: boolean;
    children: ReactNode;
  }
  export function Tooltip(props: TooltipProps): ReactNode;
}
