import { supabase } from '@/lib/supabase';
import { cachedQuery } from '@/lib/cachedQuery';

/** id/name/icon for game dropdowns; shared by Clubs, ClipUpload and AdminUpdates. Invalidate `games:` after editing games. */
export const gamePicker = () =>
  cachedQuery('games:picker', () => supabase.from('games').select('id, name, icon').order('name'));
