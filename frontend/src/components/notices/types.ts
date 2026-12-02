import type { ReactElement } from 'react';
import type { PlanNoticeCopy } from '@/lib/entitlements';

export type NoticeViewModel = PlanNoticeCopy & {
  uiComponent?: string;
};

export type NoticeComponentProps = {
  notice: NoticeViewModel;
  onDismiss: () => void;
  onCta: () => void;
  ctaBusy: boolean;
};

export type NoticeComponent = (props: NoticeComponentProps) => ReactElement;
