-- Show catalog names in Russian, like the rest of the interface. Ids stay the same.
BEGIN;

UPDATE "Language" AS t SET name = v.name FROM (VALUES
    ('ru', 'Русский'),
    ('en', 'Английский'),
    ('es', 'Испанский'),
    ('de', 'Немецкий'),
    ('fr', 'Французский'),
    ('tr', 'Турецкий'),
    ('zh', 'Китайский'),
    ('uz', 'Узбекский'),
    ('ar', 'Арабский')
) AS v(code, name) WHERE t.code = v.code;

UPDATE "Goal" AS t SET name = v.name FROM (VALUES
    ('friendship', 'Дружба'),
    ('dating', 'Знакомства'),
    ('travel', 'Попутчики'),
    ('language_exchange', 'Языковой обмен'),
    ('local_help', 'Помощь на месте / гид'),
    ('business_networking', 'Деловые контакты'),
    ('sports', 'Спорт и активный отдых'),
    ('events', 'Совместный поход на мероприятия'),
    ('other', 'Другое')
) AS v(code, name) WHERE t.code = v.code;

UPDATE "Interest" AS t SET name = v.name FROM (VALUES
    ('travel', 'Путешествия'),
    ('music', 'Музыка'),
    ('movies', 'Кино'),
    ('gaming', 'Игры'),
    ('sport', 'Спорт'),
    ('programming', 'Программирование'),
    ('startups', 'Стартапы'),
    ('photography', 'Фотография'),
    ('food', 'Еда'),
    ('cars', 'Автомобили'),
    ('books', 'Книги'),
    ('hiking', 'Походы'),
    ('nightlife', 'Ночная жизнь'),
    ('culture', 'Культура')
) AS v(old_name, name) WHERE t.name = v.old_name;

COMMIT;
