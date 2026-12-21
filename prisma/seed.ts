import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database directories...');

  // 1. Seed Languages
  const languages = [
    { code: 'ru', name: 'Русский' },
    { code: 'en', name: 'Английский' },
    { code: 'es', name: 'Испанский' },
    { code: 'de', name: 'Немецкий' },
    { code: 'fr', name: 'Французский' },
    { code: 'tr', name: 'Турецкий' },
    { code: 'zh', name: 'Китайский' },
    { code: 'uz', name: 'Узбекский' },
    { code: 'ar', name: 'Арабский' },
  ];

  console.log('Seeding Languages...');
  for (const lang of languages) {
    await prisma.language.upsert({
      where: { code: lang.code },
      update: { name: lang.name },
      create: { code: lang.code, name: lang.name },
    });
  }

  // 2. Seed Goals
  const goals = [
    { code: 'friendship', name: 'Дружба' },
    { code: 'dating', name: 'Знакомства' },
    { code: 'travel', name: 'Попутчики' },
    { code: 'language_exchange', name: 'Языковой обмен' },
    { code: 'local_help', name: 'Помощь на месте / гид' },
    { code: 'business_networking', name: 'Деловые контакты' },
    { code: 'sports', name: 'Спорт и активный отдых' },
    { code: 'events', name: 'Совместный поход на мероприятия' },
    { code: 'other', name: 'Другое' },
  ];

  console.log('Seeding Goals...');
  for (const goal of goals) {
    await prisma.goal.upsert({
      where: { code: goal.code },
      update: { name: goal.name },
      create: { code: goal.code, name: goal.name },
    });
  }

  // 3. Seed Interests
  const interests = [
    { name: 'Путешествия', category: 'lifestyle' },
    { name: 'Музыка', category: 'hobbies' },
    { name: 'Кино', category: 'hobbies' },
    { name: 'Игры', category: 'hobbies' },
    { name: 'Спорт', category: 'health' },
    { name: 'Программирование', category: 'tech' },
    { name: 'Стартапы', category: 'business' },
    { name: 'Фотография', category: 'art' },
    { name: 'Еда', category: 'lifestyle' },
    { name: 'Автомобили', category: 'lifestyle' },
    { name: 'Книги', category: 'hobbies' },
    { name: 'Походы', category: 'lifestyle' },
    { name: 'Ночная жизнь', category: 'lifestyle' },
    { name: 'Культура', category: 'art' },
  ];

  console.log('Seeding Interests...');
  for (const interest of interests) {
    await prisma.interest.upsert({
      where: { name: interest.name },
      update: { category: interest.category },
      create: { name: interest.name, category: interest.category },
    });
  }

  console.log('Seeding finished successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
