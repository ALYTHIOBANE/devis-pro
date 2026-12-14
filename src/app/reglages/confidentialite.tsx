import { LegalView } from '@/components/legal-view';
import { PRIVACY } from '@/lib/legal-content';

export default function ConfidentialiteScreen() {
  return <LegalView doc={PRIVACY} />;
}
