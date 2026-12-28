/**
 * What a look for the UI calls each window (look.js): the windows it can give text colours of their own. A window made
 * from another (the admin shop) goes by that one's.
 */
import { CashShopWin } from '../cash/cashshop.js';
import { CashTradeWin } from '../cash/cashtrade.js';
import { KiteInputWin, MemoSendWin } from '../cash/forms.js';
import { HammerWin, KarmaWin, VegaWin } from '../cash/item-tools.js';
import { MapleTVWin } from '../cash/mapletv.js';
import { MegaphoneWin } from '../cash/megaphone.js';
import { MtsWin } from '../cash/mts.js';
import { OwlWin } from '../cash/owl.js';
import { TeleportWin } from '../cash/teleport.js';
import { CarnivalWin } from '../events/carnival.js';
import { MinigameCreateWin, MinigameRoomWin } from '../events/minigame.js';
import { RpsWin } from '../events/rps.js';
import { MiniMapWin } from '../hud/minimap.js';
import { QuestAlarmWin } from '../hud/questalarm.js';
import { WorldMapWin } from '../hud/worldmap.js';
import { BookWin } from '../npc/book.js';
import { AvatarStyleDialog, DeathNotice, NpcDialog, ShopWin, SkillUpNotice, UtilBox } from '../npc/dialogs.js';
import { MedalWin } from '../npc/medal.js';
import { EquipWin } from '../player/equip.js';
import { IncubatorWin } from '../player/etc-items.js';
import { InventoryWin } from '../player/inventory.js';
import { KeyConfigWin } from '../player/keyconfig.js';
import { LegendaryWin } from '../player/legendary.js';
import { MakerWin } from '../player/maker.js';
import { MonsterBookWin } from '../player/monsterbook.js';
import { ChannelWin, GameOptWin, SysOptWin } from '../player/options.js';
import { QuestWin } from '../player/quest.js';
import { ApResetWin } from '../player/reset.js';
import { SkillWin } from '../player/skill.js';
import { StatWin } from '../player/stat.js';
import { ClaimForm, ClaimNotice } from '../social/claim.js';
import { FamilyTreeWin, FamilyWin } from '../social/family.js';
import { GuildBBSWin } from '../social/guildbbs.js';
import { GuildRankWin } from '../social/guildrank.js';
import { MemoWin } from '../social/memo.js';
import { MessengerWin } from '../social/messenger.js';
import { NewYearCardWin } from '../social/newyear.js';
import { PartySearchWin } from '../social/partysearch.js';
import { CharInfoWin, PlayerMenu } from '../social/social.js';
import { GuildContractWin, GuildMarkWin, UserListWin } from '../social/userlist.js';
import { InvitationWin, ProposalWaitWin, WeddingGiftWin } from '../social/wedding.js';
import { DueyWin } from '../trade/duey.js';
import { FredrickWin } from '../trade/fredrick.js';
import { ItemGuardWin } from '../trade/itemguard.js';
import { PlayerShopWin } from '../trade/playershop.js';
import { StorageWin } from '../trade/storage.js';
import { TradeWin } from '../trade/trade.js';

export function nameWindows() {
  const all = {
    CashShopWin, CashTradeWin, KiteInputWin, MemoSendWin, HammerWin, KarmaWin, VegaWin, MapleTVWin, MegaphoneWin, MtsWin, OwlWin, TeleportWin,
    CarnivalWin, MinigameCreateWin, MinigameRoomWin, RpsWin, MiniMapWin, QuestAlarmWin, WorldMapWin, BookWin, AvatarStyleDialog, DeathNotice, NpcDialog,
    ShopWin, SkillUpNotice, UtilBox, MedalWin, EquipWin, IncubatorWin, InventoryWin, KeyConfigWin, LegendaryWin, MakerWin, MonsterBookWin, ChannelWin,
    GameOptWin, SysOptWin, QuestWin, ApResetWin, SkillWin, StatWin, ClaimForm, ClaimNotice, FamilyTreeWin, FamilyWin, GuildBBSWin, GuildRankWin, MemoWin,
    MessengerWin, NewYearCardWin, PartySearchWin, CharInfoWin, PlayerMenu, GuildContractWin, GuildMarkWin, UserListWin, InvitationWin, ProposalWaitWin,
    WeddingGiftWin, DueyWin, FredrickWin, ItemGuardWin, PlayerShopWin, StorageWin, TradeWin,
  };
  for (const [name, C] of Object.entries(all)) C.prototype.lookName = name;
}
