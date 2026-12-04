-- «Процесс»: the path of one shipment as a scheme. Nodes = main operations (parent_id null), branches = their sub-operations.
-- Each step has an icon and who does it (actors: roles, the client, the carrier, Telegram / WhatsApp).
-- One shared scheme for the company; staff read it, admin/manager edit it.
create table if not exists public.process_steps (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.process_steps(id) on delete cascade,
  title text not null,
  note text,
  icon text,
  actors text[] not null default '{}',
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.process_steps enable row level security;
create policy "process: staff read" on public.process_steps for select to authenticated
  using ((select get_user_role()) in ('admin', 'manager', 'accountant', 'declarant', 'auto'));
create policy "process: admin/manager edit" on public.process_steps for all to authenticated
  using ((select get_user_role()) in ('admin', 'manager')) with check ((select get_user_role()) in ('admin', 'manager'));

-- Seed: the path as the CRM works today.
with nodes(sort, title, icon, actors, note) as (values
  (1, 'Заявка', 'inbox', array['manager', 'client']::text[], 'Менеджер создаёт заявку: клиент, маршрут, контейнер, цены.'),
  (2, 'Загрузка', 'package', array['carrier', 'client']::text[], 'Контейнер поставлен под загрузку. Статус «Загрузка».'),
  (3, 'Экспорт', 'truck', array['manager']::text[], 'Загрузка закончена, контейнер отправлен (дата отправки). Статус «Экспорт».'),
  (4, 'Порт перевалки', 'anchor', array['carrier']::text[], 'Бандар-Аббас, Циндао, Поти — дата в порту.'),
  (5, 'Транзит', 'map-pin', array['carrier']::text[], 'Амирабад, Баку, Сарахс, Хоргос — дата транзита.'),
  (6, 'Граница КЗ', 'flag', array['manager']::text[], 'Актау Порт, Алтынколь, Сары-агаш, Темир-Баба. Для РФ — транзит по КЗ.'),
  (7, 'Таможня', 'stamp', array['declarant']::text[], 'Оформление на таможне КЗ.'),
  (8, 'Доставка клиенту', 'truck', array['auto']::text[], 'Машина везёт клиенту, дата доставки — перевозка закрыта.'),
  (9, 'Закрытие', 'check', array['accountant']::text[], 'Финансы и возврат контейнера.')
), ins as (
  insert into public.process_steps (sort, title, icon, actors, note) select sort, title, icon, actors, note from nodes returning id, title
)
insert into public.process_steps (parent_id, sort, title, icon, actors, note)
select ins.id, b.sort, b.title, b.icon, b.actors, b.note from ins join (values
  ('Заявка', 1, 'Маршрут по точкам', 'map-pin', array['manager']::text[], 'Откуда → Порт → Транзит → Погранпереход → Город; подсказки самых частых шагов.'),
  ('Заявка', 2, 'Цены', 'wallet', array['manager']::text[], '«Доставка до РК» — платим поставщику; «Цена клиенту».'),
  ('Заявка', 3, 'Заявка перевозчику', 'send', array['telegram', 'carrier']::text[], 'Уходит в Telegram-группу перевозчика; он принимает и даёт контейнер.'),
  ('Заявка', 4, 'Договор', 'file', array['manager', 'client']::text[], 'Отметка в чек-листе документов.'),
  ('Загрузка', 1, 'Вес нетто', 'scale', array['carrier', 'telegram']::text[], 'Бот берёт вес из сообщения перевозчика.'),
  ('Загрузка', 2, 'Фото груза', 'camera', array['manager']::text[], 'Загружаются в «Документы».'),
  ('Загрузка', 3, 'Загрузочный лист', 'link', array['client']::text[], 'Клиент заполняет по ссылке.'),
  ('Загрузка', 4, 'Декларантам', 'send', array['telegram', 'declarant']::text[], 'Лист уходит декларантам, карточка «Ждут декларацию» на «Таможне».'),
  ('Загрузка', 5, 'Упаковочный лист / инвойс', 'file', array['manager', 'telegram', 'carrier']::text[], 'Файл сам уходит в чат перевозчика.'),
  ('Экспорт', 1, 'Уведомление клиенту', 'message', array['whatsapp', 'client']::text[], '«Контейнер отправлен».'),
  ('Экспорт', 2, 'Слежение', 'clock', array['telegram', 'carrier']::text[], 'Бот читает статусы перевозчика и сам ставит даты и пункты.'),
  ('Порт перевалки', 1, 'Погрузка на судно', 'ship', array['carrier']::text[], 'Ждём погрузку.'),
  ('Порт перевалки', 2, 'Коносамент', 'file', array['manager', 'carrier']::text[], 'На судне — ждём коносамент.'),
  ('Транзит', 1, 'Подход к КЗ', 'clock', array['manager', 'auto']::text[], 'Готовим машину, реквизиты, оплату.'),
  ('Граница КЗ', 1, 'Долг поставщику', 'wallet', array['accountant']::text[], '«Доставка» переходит в текущий долг поставщику.'),
  ('Граница КЗ', 2, 'Документы', 'file', array['manager', 'declarant']::text[], 'Нет документов — «На границе — нет документов».'),
  ('Граница КЗ', 3, 'Уведомление клиенту', 'message', array['whatsapp', 'client']::text[], 'Прибыл на границу.'),
  ('Таможня', 1, 'Декларация', 'file', array['declarant']::text[], 'По загрузочному листу; кнопка «Декларация готова».'),
  ('Таможня', 2, 'Растаможка', 'wallet', array['accountant']::text[], 'Стоимость по сетке: направление, размер, собственность, вес нетто.'),
  ('Таможня', 3, 'Выпуск', 'check', array['declarant', 'auto']::text[], 'Вышел с таможни — нужна машина.'),
  ('Доставка клиенту', 1, 'Машина', 'truck', array['auto']::text[], 'Раздел «Авто»: перевозчик машины, стоимость авто.'),
  ('Доставка клиенту', 2, 'Уведомление клиенту', 'message', array['whatsapp', 'client']::text[], 'Доставлен.'),
  ('Закрытие', 1, 'Оплата клиента', 'wallet', array['accountant', 'client']::text[], 'Поступление в журнале операций.'),
  ('Закрытие', 2, 'Финансы → Перевозки', 'wallet', array['accountant']::text[], 'Себестоимость и что остаётся от цены.'),
  ('Закрытие', 3, 'Возврат контейнера', 'package', array['manager', 'carrier']::text[], 'Для возвратных — вернуть порожний.')
) as b(parent, sort, title, icon, actors, note) on b.parent = ins.title;
