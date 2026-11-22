import { Module } from '@nestjs/common';
import { AuthModule } from '@/auth/auth.module';
import { LayoutTelaController } from './layout-tela.controller';
import { LayoutTelaService } from './layout-tela.service';

@Module({
  imports: [AuthModule],
  controllers: [LayoutTelaController],
  providers: [LayoutTelaService],
})
export class LayoutTelaModule {}
