import * as bcrypt from 'bcryptjs';
import { PrismaClient, Role, UserStatus } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const args = process.argv.slice(2);
  const username = args[0] ?? process.env.SUPERADMIN_USERNAME ?? 'admin';
  const password = args[1] ?? process.env.SUPERADMIN_PASSWORD;
  const phone = args[2] ?? process.env.SUPERADMIN_PHONE ?? '+22360000001';
  const name = args[3] ?? process.env.SUPERADMIN_NAME ?? 'Super Admin SuguBa';

  if (!password || password.length < 12) {
    throw new Error('Fournissez un mot de passe via SUPERADMIN_PASSWORD ou le 2e argument (12 caractères minimum).');
  }
  if (!/^\+?[1-9]\d{7,14}$/.test(phone)) {
    throw new Error('Le numéro de téléphone doit être au format international.');
  }

  const [existingUsername, existingPhone] = await Promise.all([
    prisma.user.findUnique({ where: { username } }),
    prisma.user.findUnique({ where: { phone } }),
  ]);
  if (existingUsername && existingPhone && existingUsername.id !== existingPhone.id) {
    throw new Error('Le pseudo et le téléphone appartiennent à deux comptes différents.');
  }
  if (existingUsername?.phone && existingUsername.phone !== phone) {
    throw new Error('Ce pseudo appartient déjà à un compte avec un autre téléphone.');
  }
  if (existingPhone?.username && existingPhone.username !== username) {
    throw new Error('Ce téléphone appartient déjà à un compte avec un autre pseudo.');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const existing = existingUsername ?? existingPhone;
  const user = await prisma.user.upsert({
    where: existing ? { id: existing.id } : { phone },
    update: {
      phone, username, passwordHash, name,
      role: Role.ADMIN, isSuperAdmin: true,
      status: UserStatus.ACTIVE, isMock: false,
    },
    create: {
      phone, username, passwordHash, name,
      role: Role.ADMIN, isSuperAdmin: true,
      status: UserStatus.ACTIVE, isMock: false,
    },
    select: { id: true, username: true, name: true, phone: true, role: true, status: true },
  });

  console.log('Super administrateur prêt :');
  console.log(JSON.stringify(user, null, 2));
  console.log('Le mot de passe n’est volontairement jamais affiché.');
}

main()
  .catch((error) => {
    console.error('Échec de création du super administrateur :', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
