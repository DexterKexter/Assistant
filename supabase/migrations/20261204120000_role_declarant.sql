-- Customs declarant: gets the packing list in Telegram and a card on «Таможня».
alter type public.user_role add value if not exists 'declarant';
