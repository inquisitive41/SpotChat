import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database directories...');

  // 1. Seed Languages
  const languages = [
    { code: 'ru', name: 'Russian' },
    { code: 'en', name: 'English' },
    { code: 'es', name: 'Spanish' },
    { code: 'de', name: 'German' },
    { code: 'fr', name: 'French' },
    { code: 'tr', name: 'Turkish' },
    { code: 'zh', name: 'Chinese' },
    { code: 'uz', name: 'Uzbek' },
    { code: 'ar', name: 'Arabic' },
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
    { code: 'friendship', name: 'Friendship' },
    { code: 'dating', name: 'Dating' },
    { code: 'travel', name: 'Travel Partner' },
    { code: 'language_exchange', name: 'Language Exchange' },
    { code: 'local_help', name: 'Local Help / Guide' },
    { code: 'business_networking', name: 'Business Networking' },
    { code: 'sports', name: 'Sports & Activities' },
    { code: 'events', name: 'Going to Events' },
    { code: 'other', name: 'Other' },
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
    { name: 'travel', category: 'lifestyle' },
    { name: 'music', category: 'hobbies' },
    { name: 'movies', category: 'hobbies' },
    { name: 'gaming', category: 'hobbies' },
    { name: 'sport', category: 'health' },
    { name: 'programming', category: 'tech' },
    { name: 'startups', category: 'business' },
    { name: 'photography', category: 'art' },
    { name: 'food', category: 'lifestyle' },
    { name: 'cars', category: 'lifestyle' },
    { name: 'books', category: 'hobbies' },
    { name: 'hiking', category: 'lifestyle' },
    { name: 'nightlife', category: 'lifestyle' },
    { name: 'culture', category: 'art' },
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
