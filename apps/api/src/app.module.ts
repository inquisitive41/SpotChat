import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database/database.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { ProfilesModule } from './modules/profiles/profiles.module.js';
import { LocationsModule } from './modules/locations/locations.module.js';
import { DiscoveryModule } from './modules/discovery/discovery.module.js';
import { SocialModule } from './modules/social/social.module.js';
import { ChatsModule } from './modules/chats/chats.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),
    DatabaseModule,
    AuthModule,
    UsersModule,
    ProfilesModule,
    LocationsModule,
    DiscoveryModule,
    SocialModule,
    ChatsModule,
  ],
})
export class AppModule {}
