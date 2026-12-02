import { HtmlNotice } from '@/components/notices/HtmlNotice';
import { LaunchProOfferNotice } from '@/components/notices/LaunchProOfferNotice';
import type { NoticeComponent } from '@/components/notices/types';

/**
 * Map admin `uiComponent` values to React UIs.
 * To add a notice layout: create a component that takes `NoticeComponentProps`,
 * then register it here and it will appear in the admin UI selector.
 */
export const NOTICE_COMPONENT_CATALOG: { id: string; label: string; description: string }[] = [
  { id: 'html', label: 'Rich text', description: 'Default HTML template from the admin editor' },
  { id: 'launchProOffer', label: 'Launch Pro 25% offer', description: 'Animated 25% off Pro campaign modal' },
];

const NOTICE_COMPONENTS: Record<string, NoticeComponent> = {
  html: HtmlNotice,
  launchProOffer: LaunchProOfferNotice,
};

export function resolveNoticeComponent(uiComponent?: string): NoticeComponent {
  if (uiComponent && NOTICE_COMPONENTS[uiComponent]) {
    return NOTICE_COMPONENTS[uiComponent];
  }
  return HtmlNotice;
}
