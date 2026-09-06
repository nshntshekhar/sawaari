import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtPayload, Wallet, WalletTransaction } from '@sawaari/shared';
import { ApiDataResponse } from '../../common/decorators/api-data-response.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { WithMeta } from '../../common/interceptors/response.interceptor';
import { TopUpWalletDto, WalletModel } from './dto/wallet.dto';
import { WalletService } from './wallet.service';

@ApiTags('wallet')
@Controller('wallet')
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get()
  @ApiOperation({ summary: 'The caller’s wallet, created on first read' })
  @ApiDataResponse(WalletModel)
  async mine(@CurrentUser() caller: JwtPayload): Promise<Wallet> {
    return this.wallet.forCaller(caller);
  }

  @Post('top-up')
  @ApiOperation({
    summary: 'Add money to the wallet',
    description: 'Idempotent on `reference`, so a retried payment callback cannot double-credit.',
  })
  async topUp(
    @CurrentUser() caller: JwtPayload,
    @Body() dto: TopUpWalletDto,
  ): Promise<WalletTransaction> {
    return this.wallet.topUp(caller, dto);
  }

  @Get('transactions')
  @ApiOperation({ summary: 'Ledger for the caller’s wallet, newest first' })
  async transactions(
    @CurrentUser() caller: JwtPayload,
    @Query() query: PaginationQueryDto,
  ): Promise<WithMeta<WalletTransaction[]>> {
    const page = await this.wallet.transactions(caller, query.page, query.pageSize);
    return {
      data: page.items,
      meta: { page: page.page, pageSize: page.pageSize, total: page.total, totalPages: page.totalPages },
    };
  }
}
