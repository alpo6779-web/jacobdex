// این اسکریپت Cloudflare Worker شماست.
// به عنوان بک‌اند ربات تلگرام شما عمل می‌کند.

// تعریف ثابت‌ها برای Telegram API
const TELEGRAM_API_BASE_URL = 'https://api.telegram.org/bot';

// تعریف کلیدها برای ذخیره‌سازی در KV
const ADMIN_IDS_KEY = 'admin_ids';
const LOCKED_CHANNELS_KEY = 'locked_channels';
const LOCKED_GROUPS_KEY = 'locked_groups';
const TOTAL_USERS_KEY = 'total_users'; // Key برای آمار کل کاربران
const TOTAL_DOWNLOADS_KEY = 'total_downloads'; // Key برای آمار کل دانلودها
const ACTIVE_USERS_PREFIX = 'active_users_daily_'; // Prefix برای آمار فعال روزانه
const NEW_USERS_PREFIX = 'new_users_daily_'; // Prefix برای آمار کاربران جدید روزانه

// --- Callbacks برای Inline Keyboard Buttons ادمین ---
const CB_ADMIN_STATS = 'admin_stats';
const CB_ADMIN_USERS = 'admin_users';
const CB_ADMIN_SETTINGS = 'admin_settings';
const CB_ADMIN_CHANNELS = 'admin_channels';
const CB_ADMIN_GROUPS = 'admin_groups';
const CB_ADMIN_BROADCAST = 'admin_broadcast';
const CB_ADMIN_ADD_ADMIN = 'admin_add_admin';
const CB_ADMIN_REMOVE_ADMIN = 'admin_remove_admin';
const CB_BACK_TO_ADMIN_MAIN = 'back_to_admin_main';
const CB_ADMIN_PANEL = 'admin_panel';
const CB_INITIATE_ADD_CHANNEL = 'initiate_add_channel';
const CB_INITIATE_ADD_GROUP = 'initiate_add_group';

// Callbacks جدید برای مدیریت کانال/گروه (اینها دیگر برای دکمه استفاده نمی‌شوند، فقط برای پیشوند حذف)
const CB_REMOVE_CHANNEL_PREFIX = 'remove_channel_'; // Prefix for deleting a specific channel
const CB_REMOVE_GROUP_PREFIX = 'remove_group_'; // Prefix for deleting a specific group

// برای حالت‌های ادمین (مانند Broadcast یا افزودن کانال/گروه)
const ADMIN_STATE_PREFIX = 'admin_state_'; // برای ذخیره حالت ادمین در KV

// --- Callbacks برای Inline Keyboard Buttons کاربران ---
const CB_USER_HELP = 'user_help';
const CB_USER_SHARE = 'user_share_bot'; // این در واقع callback نیست، بلکه switch_inline_query است
const CB_USER_DONATE = 'user_donate';
const CB_USER_CREATOR = 'user_creator'; // اضافه شد
const CB_BACK_TO_USER_MAIN = 'back_to_user_main';

// یک Map برای ذخیره توکن ربات به صورت موقت (برای جلوگیری از فراخوانی مکرر از env)
const cachedBotToken = new Map();

// کپشن پیش‌فرض برای ویدیوها و عکس‌ها
const DEFAULT_CAPTION = `✨ Jacob Downloader Bot

✅ دانلود با کیفیت اصلی انجام شد

🔗 @JacobDownloaderBot`;

/**
 * Main entry point for the Worker. Handles incoming requests.
 * We only expect POST requests from Telegram's webhook.
 */
export default {
    async fetch(request, env, ctx) {
        // Cache the bot token from environment variables
        let TELEGRAM_BOT_TOKEN;
        if (!cachedBotToken.has('token')) {
            if (!env.TELEGRAM_BOT_TOKEN) {
                console.error('TELEGRAM_BOT_TOKEN is not defined in environment variables.');
                return new Response('TELEGRAM_BOT_TOKEN is not configured.', { status: 500 });
            }
            cachedBotToken.set('token', env.TELEGRAM_BOT_TOKEN);
        }
        TELEGRAM_BOT_TOKEN = cachedBotToken.get('token');

        // Ensure STORAGE (KV binding) is available
        if (!env.STORAGE) {
            console.error('KV Storage binding (STORAGE) is not configured.');
            return new Response('KV Storage is not configured.', { status: 500 });
        }
        const STORAGE = env.STORAGE; // Access the KV binding

        if (request.method !== 'POST') {
            return new Response('این ربات فقط درخواست‌های POST از تلگرام را می‌پذیرد.', { status: 405 });
        }

        // Parse the incoming update from Telegram
        const update = await request.json();

        // Check for callback queries
        if (update.callback_query) {
            const callbackQuery = update.callback_query;
            const callbackData = callbackQuery.data;
            const callbackChatId = callbackQuery.message.chat.id;
            const callbackMessageId = callbackQuery.message.message_id;
            const callbackUserId = callbackQuery.from.id;

            // First, answer the callback query to dismiss the loading state on the button
            await answerCallbackQuery(callbackQuery.id, TELEGRAM_BOT_TOKEN);

            let adminIds = await getStoredAdmins(STORAGE);
            const isAdminCallback = adminIds.includes(callbackUserId.toString());

            // Handle admin callbacks
            if (isAdminCallback) {
                if (callbackData.startsWith(CB_REMOVE_CHANNEL_PREFIX)) {
                    const channelIdToRemove = callbackData.substring(CB_REMOVE_CHANNEL_PREFIX.length);
                    await handleRemoveChannel(callbackChatId, channelIdToRemove, STORAGE, TELEGRAM_BOT_TOKEN, callbackMessageId);
                } else if (callbackData.startsWith(CB_REMOVE_GROUP_PREFIX)) {
                    const groupIdToRemove = callbackData.substring(CB_REMOVE_GROUP_PREFIX.length);
                    await handleRemoveGroup(callbackChatId, groupIdToRemove, STORAGE, TELEGRAM_BOT_TOKEN, callbackMessageId);
                } else {
                    switch (callbackData) {
                        case CB_ADMIN_STATS:
                            await handleStatsCommand(callbackChatId, STORAGE, TELEGRAM_BOT_TOKEN, true, callbackMessageId);
                            break;
                        case CB_ADMIN_USERS:
                            await handleAdminUsers(callbackChatId, TELEGRAM_BOT_TOKEN, callbackMessageId);
                            break;
                        case CB_ADMIN_CHANNELS:
                            await handleAdminChannels(callbackChatId, STORAGE, TELEGRAM_BOT_TOKEN, callbackMessageId, false);
                            break;
                            case CB_INITIATE_ADD_CHANNEL:  // این خط رو اضافه کن
                            await handleInitiateAddChannel(callbackChatId, TELEGRAM_BOT_TOKEN, STORAGE, callbackMessageId);
                            break;
                        case CB_ADMIN_GROUPS:
                            await handleAdminGroups(callbackChatId, STORAGE, TELEGRAM_BOT_TOKEN, callbackMessageId, false);
                            break;
                        case CB_ADMIN_SETTINGS:
                            await handleAdminSettings(callbackChatId, TELEGRAM_BOT_TOKEN, callbackMessageId);
                            break;
                        case CB_ADMIN_BROADCAST:
                            await handleBroadcastInitiation(callbackChatId, TELEGRAM_BOT_TOKEN, STORAGE, callbackMessageId);
                            break;
                        case CB_ADMIN_PANEL:
                        case CB_BACK_TO_ADMIN_MAIN:
                            await sendAdminPanel(callbackChatId, TELEGRAM_BOT_TOKEN, STORAGE, false, callbackMessageId);
                            break;
                        default:
                            await editMessageText(callbackChatId, callbackMessageId, '🤔 دستور ناشناخته ادمین.', {}, TELEGRAM_BOT_TOKEN);
                            break;
                    }
                }
            } else {
                switch (callbackData) {
                    case CB_USER_HELP:
                        await handleUserHelp(callbackChatId, TELEGRAM_BOT_TOKEN, callbackMessageId);
                        break;
                    case CB_USER_DONATE:
                        await editMessageText(callbackChatId, callbackMessageId, '❤️ ممنون از حمایت شما! برای حمایت مالی، می‌توانید از طریق [لینک حمایت] اقدام کنید.', { parse_mode: 'Markdown', reply_markup: { inline_keyboard: [[{ text: '🔙 بازگشت', callback_data: CB_BACK_TO_USER_MAIN }]] } }, TELEGRAM_BOT_TOKEN);
                        break;
                    case CB_USER_CREATOR:
                        await handleUserCreator(callbackChatId, TELEGRAM_BOT_TOKEN, callbackMessageId);
                        break;
                    case CB_BACK_TO_USER_MAIN:
                        const currentUser = callbackQuery.from;
                        const currentUserName = currentUser.username || currentUser.first_name;
                        await handleStartCommand(callbackChatId, currentUserName, isAdminCallback, TELEGRAM_BOT_TOKEN, true, callbackMessageId);
                        break;
                    default:
                        await sendMessage(callbackChatId, '🤔 عملیات ناشناخته.', {}, TELEGRAM_BOT_TOKEN);
                        break;
                }
            }
            return new Response('OK');
        }

        // We primarily care about 'message' updates
        if (!update.message) {
            return new Response('OK');
        }

        const message = update.message;
        const chatId = message.chat.id;
        const userId = message.from.id;
        const userName = message.from.username || message.from.first_name;
        const text = message.text;

        // Initialize admin list if it doesn't exist
        let adminIds = await getStoredAdmins(STORAGE);
        if (adminIds.length === 0) {
            adminIds.push(userId.toString());
            await STORAGE.put(ADMIN_IDS_KEY, JSON.stringify(adminIds));
            await sendMessage(chatId, `🎉 خوش آمدید! ${userName} عزیز. شما اولین کاربر هستید و به طور خودکار به عنوان مدیر ربات اضافه شدید. برای مدیریت ربات، از دکمه "ورود به پنل مدیریت" در پیام خوش آمدگویی استفاده کنید.`, {}, TELEGRAM_BOT_TOKEN);
        }

        const isAdmin = adminIds.includes(userId.toString());

        // Update user statistics (total, active, new)
        ctx.waitUntil(updateUserStats(STORAGE, userId.toString()));

        // 🔥 بهینه‌سازی: فقط وقتی قفل وجود داره چک کن
        const lockedChannels = await getStoredChannels(STORAGE);
        const lockedGroups = await getStoredGroups(STORAGE);
        
        // اگر هیچ قفلی وجود نداره، اصلاً چک نکن
        if (lockedChannels.length > 0 || lockedGroups.length > 0) {
            const isLockedChat = await checkIfChatIsLocked(STORAGE, chatId);
            if (isLockedChat) {
                const isMember = await checkUserMembershipInLockedChats(STORAGE, TELEGRAM_BOT_TOKEN, userId);
                if (!isMember && !isAdmin) {
                    await sendMessage(chatId, `⚠️ برای استفاده از این ربات، لطفاً ابتدا در کانال‌ها و گروه‌های زیر عضو شوید:\n\n` +
                                             `🔗 کانال‌ها: ${await getLockedChannelLinks(STORAGE)}\n` +
                                             `🔗 گروه‌ها: ${await getLockedGroupLinks(STORAGE)}\n\n` +
                                             `پس از عضویت، دوباره امتحان کنید.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
                    return new Response('OK');
                }
            }
        }

        // Check for admin state (broadcast, add channel/group)
        const adminStateKey = `${ADMIN_STATE_PREFIX}${userId}`;
        const currentAdminState = await STORAGE.get(adminStateKey);

        if (isAdmin && currentAdminState) {
            if (text && text.startsWith('/cancel')) {
                await STORAGE.delete(adminStateKey);
                await sendMessage(chatId, 'عملیات لغو شد.', {}, TELEGRAM_BOT_TOKEN);
                await sendAdminPanel(chatId, TELEGRAM_BOT_TOKEN, STORAGE);
                return new Response('OK');
            }

            switch (currentAdminState) {
                case 'awaiting_broadcast_message':
                    if (message.text || message.photo || message.video) {
                        await executeBroadcast(chatId, message, STORAGE, TELEGRAM_BOT_TOKEN, ctx);
                    } else {
                        await sendMessage(chatId, '❌ لطفاً یک پیام متنی، عکس یا ویدئو برای ارسال همگانی ارسال کنید.', {}, TELEGRAM_BOT_TOKEN);
                    }
                    return new Response('OK');
                // در بخش اصلی fetch function:
case 'awaiting_channel_id':
    await handleAddChannel(chatId, text, STORAGE, TELEGRAM_BOT_TOKEN);
    await STORAGE.delete(adminStateKey);
    // نیازی به فراخوانی مجدد handleAdminChannels نیست چون handleAddChannel خودش sendAdminPanel رو صدا می‌زنه
    return new Response('OK');
                case 'awaiting_group_id':
                    await handleAddGroup(chatId, text, STORAGE, TELEGRAM_BOT_TOKEN);
                    await STORAGE.delete(adminStateKey);
                    await handleAdminGroups(chatId, STORAGE, TELEGRAM_BOT_TOKEN);
                    return new Response('OK');
            }
        }

        // --- Command Handling ---
        if (text) {
            if (text.startsWith('/start')) {
                await handleStartCommand(chatId, userName, isAdmin, TELEGRAM_BOT_TOKEN);
            } else if ((text.startsWith('/stat') || text.startsWith('/stats')) && isAdmin) {
                await handleStatsCommand(chatId, STORAGE, TELEGRAM_BOT_TOKEN);
            } else if (text.startsWith('/admin') && isAdmin) {
                await sendAdminPanel(chatId, TELEGRAM_BOT_TOKEN, STORAGE);
            } else if (text.startsWith('/addadmin') && isAdmin) {
                await handleAddAdmin(chatId, text, STORAGE, TELEGRAM_BOT_TOKEN);
            } else if (text.startsWith('/removeadmin') && isAdmin) {
                await handleRemoveAdmin(chatId, text, STORAGE, TELEGRAM_BOT_TOKEN);
            } else if (text.startsWith('http') || text.startsWith('https://')) {
                if (text.includes('instagram.com')) {
                    await handleInstagramLink(chatId, text, TELEGRAM_BOT_TOKEN, env, STORAGE, ctx);
                } else {
                    await sendMessage(chatId, '🚫 لینک ارسالی شما اینستاگرام نیست. لطفاً یک لینک معتبر اینستاگرام ارسال کنید.', {}, TELEGRAM_BOT_TOKEN);
                }
            } else {
                await sendMessage(chatId, '🤔 پیام شما را متوجه نشدم. لطفاً لینک اینستاگرام ارسال کنید یا از دستورات مجاز استفاده نمایید.', {}, TELEGRAM_BOT_TOKEN);
            }
        }

        return new Response('OK');
    }
};

/**
 * Handles the /start command.
 */
async function handleStartCommand(chatId, userName, isAdmin, TELEGRAM_BOT_TOKEN, isCallbackCall = false, messageId = null) {
    let welcomeMessage = `✨ به ربات دانلودر اینستاگرام خوش آمدید! ✨

🌺 سلام ${userName} عزیز
🤖 من ربات قدرتمند دانلود محتوای اینستاگرام هستم

📥 امکانات ربات:
• دانلود پست‌های عکس و ویدئو
• دانلود ریلز و استوری‌ها
• کیفیت اصلی و بدون افت
• سرعت بالا و پشتیبانی ۲۴ ساعته

🎯 فقط کافیست لینک پست اینستاگرام را برای من ارسال کنید!

⚡ برای شروع، یک لینک اینستاگرام ارسال کنید...

💎 جهت ارتباط با پشتیبانی:
 @MrGolmakany`;

    const userKeyboard = {
        inline_keyboard: [
            [{ text: '❓ راهنما و سوالات متداول', callback_data: CB_USER_HELP }],
            [{ text: '🤝 اشتراک‌گذاری ربات', switch_inline_query: `بهترین دانلودر اینستاگرام: @JacobDownloaderBot` }],
            [{ text: '👨‍💻 سازنده ربات', callback_data: CB_USER_CREATOR }],
        ]
    };

    if (isAdmin) {
        userKeyboard.inline_keyboard.push(
            [{ text: '⚙️ ورود به پنل مدیریت', callback_data: CB_ADMIN_PANEL }]
        );
    }

    if (isCallbackCall && messageId) {
        await editMessageText(chatId, messageId, welcomeMessage, { parse_mode: 'Markdown', reply_markup: userKeyboard }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, welcomeMessage, { parse_mode: 'Markdown', reply_markup: userKeyboard }, TELEGRAM_BOT_TOKEN);
    }
}

/**
 * Sends the main admin panel with inline keyboard buttons.
 */
async function sendAdminPanel(chatId, TELEGRAM_BOT_TOKEN, STORAGE, isInitialCall = true, messageId = null) {
    const adminStateKey = `${ADMIN_STATE_PREFIX}${chatId}`;
    await STORAGE.delete(adminStateKey);

    const adminPanelText = `🔰 پنل مدیریت حرفه‌ای 🔰

📊 دسترسی‌های مدیریتی:
╔══════════════════════╗
║ 📈 آمار و گزارشات    ║
║ 👥 مدیریت کاربران     ║
║ 🔗 مدیریت کانال‌ها   ║
║ 👥 مدیریت گروه‌ها     ║
║ 📢 ارسال همگانی      ║
║ ⚙️ تنظیمات پیشرفته   ║
╚══════════════════════╝

🎛 از گزینه‌های زیر برای مدیریت ربات استفاده نمایید...`;

    const inlineKeyboard = {
        inline_keyboard: [
            [
                { text: '📈 آمار ربات', callback_data: CB_ADMIN_STATS },
                { text: '👥 مدیریت کاربران', callback_data: CB_ADMIN_USERS }
            ],
            [
                { text: '🔗 مدیریت کانال‌ها', callback_data: CB_ADMIN_CHANNELS },
                { text: '👥 مدیریت گروه‌ها', callback_data: CB_ADMIN_GROUPS }
            ],
            [
                { text: '📢 پیام همگانی', callback_data: CB_ADMIN_BROADCAST },
                { text: '🛠️ تنظیمات ربات', callback_data: CB_ADMIN_SETTINGS },
                { text: '🔙 بازگشت', callback_data: CB_USER_CREATOR }
            ]
        ]
    };

    if (isInitialCall) {
        await sendMessage(chatId, adminPanelText, { parse_mode: 'Markdown', reply_markup: inlineKeyboard }, TELEGRAM_BOT_TOKEN);
    } else {
        await editMessageText(chatId, messageId, adminPanelText, { parse_mode: 'Markdown', reply_markup: inlineKeyboard }, TELEGRAM_BOT_TOKEN);
    }
}

/**
 * Handles adding an admin.
 */
async function handleAddAdmin(chatId, text, STORAGE, TELEGRAM_BOT_TOKEN) {
    const parts = text.split(' ');
    if (parts.length < 2) {
        await sendMessage(chatId, '❌ فرمت صحیح: `/addadmin <user_id>`', { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
        return;
    }
    const userIdToAdd = parts[1].trim();
    let adminIds = await getStoredAdmins(STORAGE);
    if (!adminIds.includes(userIdToAdd)) {
        adminIds.push(userIdToAdd);
        await STORAGE.put(ADMIN_IDS_KEY, JSON.stringify(adminIds));
        await sendMessage(chatId, `✅ کاربر \`${userIdToAdd}\` به عنوان مدیر اضافه شد.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, `ℹ️ کاربر \`${userIdToAdd}\` قبلاً مدیر بوده است.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    }
}

/**
 * Handles removing an admin.
 */
async function handleRemoveAdmin(chatId, text, STORAGE, TELEGRAM_BOT_TOKEN) {
    const parts = text.split(' ');
    if (parts.length < 2) {
        await sendMessage(chatId, '❌ فرمت صحیح: `/removeadmin <user_id>`', { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
        return;
    }
    const userIdToRemove = parts[1].trim();
    let adminIds = await getStoredAdmins(STORAGE);
    const initialLength = adminIds.length;
    adminIds = adminIds.filter(id => id !== userIdToRemove);
    if (adminIds.length < initialLength) {
        await STORAGE.put(ADMIN_IDS_KEY, JSON.stringify(adminIds));
        await sendMessage(chatId, `🗑️ کاربر \`${userIdToRemove}\` از لیست مدیران حذف شد.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, `ℹ️ کاربر \`${userIdToRemove}\` در لیست مدیران یافت نشد.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    }
}

/**
 * Handles adding a channel to the lock list.
 */
async function handleAddChannel(chatId, channelId, STORAGE, TELEGRAM_BOT_TOKEN) {
    console.log(`🔄 Adding channel: ${channelId}`);
    
    // پاک کردن فضاهای اضافی
    const channelIdToAdd = channelId.trim();
    
    // بررسی معتبر بودن شناسه
    if (!channelIdToAdd || isNaN(channelIdToAdd)) {
        await sendMessage(chatId, '❌ شناسه کانال نامعتبر است. لطفاً یک عدد معتبر ارسال کنید (مانند -1001234567890).', {}, TELEGRAM_BOT_TOKEN);
        return;
    }

    // بررسی اینکه شناسه با -100 شروع شود (برای کانال‌های عمومی)
    if (!channelIdToAdd.startsWith('-100')) {
        await sendMessage(chatId, '❌ شناسه کانال باید با -100 شروع شود. این شناسه مربوط به کانال‌های عمومی تلگرام است.', {}, TELEGRAM_BOT_TOKEN);
        return;
    }

    let lockedChannels = await getStoredChannels(STORAGE);
    
    if (!lockedChannels.includes(channelIdToAdd)) {
        lockedChannels.push(channelIdToAdd);
        await STORAGE.put(LOCKED_CHANNELS_KEY, JSON.stringify(lockedChannels));
        await sendMessage(chatId, `✅ کانال \`${channelIdToAdd}\` با موفقیت به لیست قفل اضافه شد.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, `ℹ️ کانال \`${channelIdToAdd}\` قبلاً در لیست قفل وجود دارد.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    }
    
    // برگشت به پنل مدیریت
    await sendAdminPanel(chatId, TELEGRAM_BOT_TOKEN, STORAGE);
}

/**
 * Handles removing a channel from the lock list.
 */
async function handleRemoveChannel(chatId, channelIdToRemove, STORAGE, TELEGRAM_BOT_TOKEN, messageId = null) {
    let lockedChannels = await getStoredChannels(STORAGE);
    const initialLength = lockedChannels.length;
    lockedChannels = lockedChannels.filter(id => id !== channelIdToRemove);
    if (lockedChannels.length < initialLength) {
        await STORAGE.put(LOCKED_CHANNELS_KEY, JSON.stringify(lockedChannels));
        await sendMessage(chatId, `🗑️ کانال \`${channelIdToRemove}\` از لیست قفل حذف شد.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, `ℹ️ کانال \`${channelIdToRemove}\` در لیست قفل یافت نشد.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    }
    await handleAdminChannels(chatId, STORAGE, TELEGRAM_BOT_TOKEN, messageId);
}

/**
 * Handles adding a group to the lock list.
 */
async function handleAddGroup(chatId, groupId, STORAGE, TELEGRAM_BOT_TOKEN) {
    if (!groupId || isNaN(groupId)) {
        await sendMessage(chatId, '❌ شناسه گروه نامعتبر است. لطفاً یک عدد (مانند \`-123456789\`) ارسال کنید.', { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
        return;
    }
    const groupIdToAdd = groupId.trim();
    let lockedGroups = await getStoredGroups(STORAGE);
    if (!lockedGroups.includes(groupIdToAdd)) {
        lockedGroups.push(groupIdToAdd);
        await STORAGE.put(LOCKED_GROUPS_KEY, JSON.stringify(lockedGroups));
        await sendMessage(chatId, `✅ گروه \`${groupIdToAdd}\` به لیست قفل اضافه شد.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, `ℹ️ گروه \`${groupIdToAdd}\` قبلاً در لیست قفل بوده است.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    }
}

/**
 * Handles removing a group from the lock list.
 */
async function handleRemoveGroup(chatId, groupIdToRemove, STORAGE, TELEGRAM_BOT_TOKEN, messageId = null) {
    let lockedGroups = await getStoredGroups(STORAGE);
    const initialLength = lockedGroups.length;
    lockedGroups = lockedGroups.filter(id => id !== groupIdToRemove);
    if (lockedGroups.length < initialLength) {
        await STORAGE.put(LOCKED_GROUPS_KEY, JSON.stringify(lockedGroups));
        await sendMessage(chatId, `🗑️ گروه \`${groupIdToRemove}\` از لیست قفل حذف شد.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, `ℹ️ گروه \`${groupIdToRemove}\` در لیست قفل یافت نشد.`, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
    }
    await handleAdminGroups(chatId, STORAGE, TELEGRAM_BOT_TOKEN, messageId);
}

async function handleBroadcastInitiation(chatId, TELEGRAM_BOT_TOKEN, STORAGE, messageId = null) {
    const adminStateKey = `${ADMIN_STATE_PREFIX}${chatId}`;
    await STORAGE.put(adminStateKey, 'awaiting_broadcast_message', { expirationTtl: 300 });

    const broadcastMessage = `📢 حالت ارسال پیام همگانی\n\n💬 لطفاً پیام خود را ارسال کنید:\n\n• متن پیام\n• عکس با کپشن\n• ویدئو با کپشن\n\n⏰ زمان مجاز: ۵ دقیقه\n❌ لغو عملیات: ارسال /cancel\n\n💡 نکته: کپشن عکس/ویدئو به عنوان متن پیام ارسال می‌شود`;

    const inlineKeyboard = {
        inline_keyboard: [
            [{ text: '🔙 بازگشت به پنل ادمین', callback_data: CB_BACK_TO_ADMIN_MAIN }]
        ]
    };

    if (messageId) {
        await editMessageText(chatId, messageId, broadcastMessage, { parse_mode: 'Markdown', reply_markup: inlineKeyboard }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, broadcastMessage, { parse_mode: 'Markdown', reply_markup: inlineKeyboard }, TELEGRAM_BOT_TOKEN);
    }
}

async function executeBroadcast(adminChatId, message, STORAGE, TELEGRAM_BOT_TOKEN, ctx) {
    const adminStateKey = `${ADMIN_STATE_PREFIX}${adminChatId}`;
    await STORAGE.delete(adminStateKey);

    const totalUsersRaw = await STORAGE.get(TOTAL_USERS_KEY);
    const users = totalUsersRaw ? JSON.parse(totalUsersRaw) : [];

    if (users.length === 0) {
        await sendMessage(adminChatId, '❌ هیچ کاربری برای ارسال پیام همگانی یافت نشد', {}, TELEGRAM_BOT_TOKEN);
        await sendAdminPanel(adminChatId, TELEGRAM_BOT_TOKEN, STORAGE);
        return;
    }

    const sendingMessage = await sendMessage(adminChatId, `📢 آغاز ارسال پیام همگانی\n\n👥 تعداد کاربران: ${users.length} نفر\n🔄 در حال ارسال...`, {}, TELEGRAM_BOT_TOKEN);
    const sendingMessageId = sendingMessage ? sendingMessage.message_id : null;

    let sentCount = 0;
    let failedCount = 0;

    ctx.waitUntil(
        (async () => {
            for (const userId of users) {
                try {
                    if (userId === adminChatId.toString()) {
                        continue;
                    }

                    if (message.text) {
                        await sendMessage(userId, message.text, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
                    } else if (message.photo && message.photo.length > 0) {
                        const fileId = message.photo[message.photo.length - 1].file_id;
                        await sendPhotoByFileId(userId, fileId, message.caption || '', TELEGRAM_BOT_TOKEN);
                    } else if (message.video) {
                        const fileId = message.video.file_id;
                        await sendVideoByFileId(userId, fileId, message.caption || '', TELEGRAM_BOT_TOKEN);
                    }
                    sentCount++;
                    
                    // تأخیر برای جلوگیری از محدودیت تلگرام
                    await new Promise(resolve => setTimeout(resolve, 100));
                    
                } catch (error) {
                    failedCount++;
                    console.error(`Failed to send broadcast to user ${userId}:`, error);
                }
            }
            
            const finalReport = `📊 گزارش نهایی ارسال همگانی\n\n` +
                               `✅ ارسال موفق: ${sentCount} کاربر\n` +
                               `❌ ناموفق: ${failedCount} کاربر\n` +
                               `📈 نرخ موفقیت: ${Math.round((sentCount / users.length) * 100)}%\n\n` +
                               `🎉 عملیات به پایان رسید`;
                               
            if (sendingMessageId) {
                await editMessageText(adminChatId, sendingMessageId, finalReport, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
            } else {
                await sendMessage(adminChatId, finalReport, { parse_mode: 'Markdown' }, TELEGRAM_BOT_TOKEN);
            }
            await sendAdminPanel(adminChatId, TELEGRAM_BOT_TOKEN, STORAGE);
        })()
    );
}

async function handleInstagramLink(chatId, url, TELEGRAM_BOT_TOKEN, env, STORAGE, ctx) {
    // پیام در حال دریافت
    const processingMessage = await sendMessage(
        chatId,
        '⏳ در حال دریافت محتوا از اینستاگرام...\n\n🔄 لطفاً چند لحظه صبر کنید',
        {},
        TELEGRAM_BOT_TOKEN
    );

    try {
        const downloadResult = await downloadInstagramContent(url, env);

        console.log("📌 Instagram API result:", JSON.stringify(downloadResult, null, 2));

        // اگر محتوایی یافت شد
        if (downloadResult?.success && Array.isArray(downloadResult.media) && downloadResult.media.length > 0) {

            // حذف پیام در حال پردازش
            if (processingMessage?.message_id) {
                await deleteMessage(chatId, processingMessage.message_id, TELEGRAM_BOT_TOKEN);
            }

            await sendMessage(chatId, '✅ محتوای مورد نظر با موفقیت دریافت شد!\n\n📤 در حال ارسال...', {}, TELEGRAM_BOT_TOKEN);

            for (const item of downloadResult.media) {
                console.log("➡ رسانه یافت شد:", item);

                // اگر نوع رسانه ویدیو باشد
                if (item.type && item.type.toLowerCase() === 'video') {
                    await sendVideo(chatId, item.url, DEFAULT_CAPTION, TELEGRAM_BOT_TOKEN);
                } 
                // هر چیز غیر ویدیو → عکس
                else {
                    await sendPhoto(chatId, item.url, DEFAULT_CAPTION, TELEGRAM_BOT_TOKEN);
                }

                // جلوگیری از محدودیت تلگرام
                await new Promise(resolve => setTimeout(resolve, 1000));
            }

            // پیام نهایی موفقیت‌آمیز
            await sendMessage(
                chatId,
                '🎉 دانلود با موفقیت انجام شد!\n\n💫 برای دانلود محتوای بیشتر، لینک جدید ارسال کنید...',
                {},
                TELEGRAM_BOT_TOKEN
            );

            ctx.waitUntil(incrementTotalDownloads(STORAGE));
            return;
        }

        // اگر نتیجه موفق نبود
        if (processingMessage?.message_id) {
            await deleteMessage(chatId, processingMessage.message_id, TELEGRAM_BOT_TOKEN);
        }

        await sendMessage(
            chatId,
            `❌ متأسفانه در دریافت محتوا مشکلی پیش آمد\n\n🔍 علت احتمالی:\n• لینک نامعتبر است\n• پست حذف شده\n• محدودیت دسترسی\n\n💡 لطفاً لینک معتبر دیگری ارسال کنید`,
            {},
            TELEGRAM_BOT_TOKEN
        );

    } catch (error) {
        console.error('❌ Error in handleInstagramLink:', error);

        if (processingMessage?.message_id) {
            await deleteMessage(chatId, processingMessage.message_id, TELEGRAM_BOT_TOKEN);
        }

        await sendMessage(
            chatId,
            '⚠️ خطا در پردازش درخواست\n\n🔄 لطفاً چند دقیقه دیگر مجدداً تلاش کنید',
            {},
            TELEGRAM_BOT_TOKEN
        );
    }
}
/**
 * Uses APIhut.in for Instagram downloads.
 */
async function downloadInstagramContent(instagramUrl, env) {
    if (!env.APIHUT_API_TOKEN) {
        console.error('APIHUT_API_TOKEN is not defined in environment variables.');
        return { success: false, error: 'خطا: کلید API APIhut تعریف نشده است.' };
    }

    const apiUrl = `https://apihut.in/api/download/videos`;

    try {
        const requestBody = {
            "video_url": instagramUrl,
            "type": "instagram",
            "user_id": "YOUR_APIHUT_USER_ID"
        };

        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'User-Agent': 'Cloudflare-Worker-Instagram-Bot/1.0',
                'X-Avatar-Key': env.APIHUT_API_TOKEN
            },
            body: JSON.stringify(requestBody)
        });

        if (response.status === 429) {
            console.log('⏳ APIhut Rate Limit Hit, waiting 1.5 seconds...');
            await new Promise(resolve => setTimeout(resolve, 1500));
            
            const retryResponse = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'Cloudflare-Worker-Instagram-Bot/1.0',
                    'X-Avatar-Key': env.APIHUT_API_TOKEN
                },
                body: JSON.stringify(requestBody)
            });
            
            if (!retryResponse.ok) {
                const errorText = await retryResponse.text();
                console.error(`Failed after retry: ${retryResponse.status} - ${errorText}`);
                return { 
                    success: false, 
                    error: `سرویس دانلودر شلوغ است. لطفاً ۱۰ ثانیه دیگر تلاش کنید.` 
                };
            }
            
            const retryData = await retryResponse.json();
            return processApiResponse(retryData);
        }

        if (!response.ok) {
            const errorText = await response.text();
            console.error(`Failed to fetch from APIhut: ${response.status} - ${response.statusText}`, errorText);
            return { success: false, error: `خطا از سرویس دانلودر (کد وضعیت: ${response.status})` };
        }

        const data = await response.json();
        return processApiResponse(data);

    } catch (error) {
        console.error('Error calling APIhut:', error);
        return { success: false, error: `خطا در ارتباط با سرویس دانلودر: ${error.message}` };
    }
}

// تابع کمکی برای پردازش پاسخ
function processApiResponse(data) {
    console.log('🔧 Raw API response:', JSON.stringify(data, null, 2));
    
    const mediaItems = [];

    if (data.success === 1 && Array.isArray(data.data) && data.data.length > 0) {
        for (const item of data.data) {
            console.log('📄 Processing media item:', item);
            
            // بررسی می‌کنیم آیتم معتبر هست
            if (item.url && item.type) {
                let mediaUrl = item.url;
                
                // اگر URL مربوط به rapidcdn (thumbnail) هست، سعی می‌کنیم URL اصلی رو پیدا کنیم
                if (mediaUrl.includes('rapidcdn.app') && mediaUrl.includes('thumb')) {
                    console.log('🔄 Detected thumbnail URL, looking for original...');
                    
                    // اگر فیلد دیگری برای URL اصلی وجود دارد
                    if (item.download_url) {
                        mediaUrl = item.download_url;
                        console.log('✅ Using download_url:', mediaUrl);
                    } else if (item.original_url) {
                        mediaUrl = item.original_url;
                        console.log('✅ Using original_url:', mediaUrl);
                    } else {
                        console.log('❌ No alternative URL found, using thumbnail URL');
                    }
                }
                
                // بررسی می‌کنیم URL کامل هست
                if (!mediaUrl.startsWith('http')) {
                    mediaUrl = 'https:' + mediaUrl;
                }
                
                mediaItems.push({
                    type: item.type.toLowerCase(),
                    url: mediaUrl,
                    caption: item.filename || ''
                });
                
                console.log(`✅ Added ${item.type}: ${mediaUrl}`);
            } else {
                console.log('❌ Invalid media item:', item);
            }
        }
    } else {
        console.error('❌ API response indicates failure');
        return { 
            success: false, 
            error: data.message || 'مشکل در دریافت اطلاعات از سرور' 
        };
    }

    if (mediaItems.length > 0) {
        console.log(`✅ Found ${mediaItems.length} valid media items`);
        return { success: true, media: mediaItems };
    } else {
        console.error('❌ No valid media items found after processing');
        return { 
            success: false, 
            error: 'هیچ محتوای معتبری برای دانلود یافت نشد' 
        };
    }
}

// --- Telegram API Helper Functions ---

async function sendMessage(chatId, text, options = {}, TELEGRAM_BOT_TOKEN) {
    if (!TELEGRAM_BOT_TOKEN) {
        console.error('TELEGRAM_BOT_TOKEN is not available in sendMessage.');
        return null;
    }
    const url = `${TELEGRAM_API_BASE_URL}${TELEGRAM_BOT_TOKEN}/sendMessage`;
    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text: text, ...options })
        });
        if (response.ok) {
            const data = await response.json();
            return data.result;
        } else {
            const errorText = await response.text();
            console.error('خطا در ارسال پیام:', errorText);
            return null;
        }
    } catch (error) {
            console.error('خطا در ارسال پیام:', error);
            return null;
    }
}

async function editMessageText(chatId, messageId, text, options = {}, TELEGRAM_BOT_TOKEN) {
    if (!TELEGRAM_BOT_TOKEN) {
        console.error('TELEGRAM_BOT_TOKEN is not available in editMessageText.');
        return;
    }
    const url = `${TELEGRAM_API_BASE_URL}${TELEGRAM_BOT_TOKEN}/editMessageText`;
    try {
        await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, message_id: messageId, text: text, ...options })
        });
    } catch (error) {
        console.error('خطا در ویرایش پیام:', error);
    }
}

async function answerCallbackQuery(callbackQueryId, TELEGRAM_BOT_TOKEN, text = '', showAlert = false) {
    if (!TELEGRAM_BOT_TOKEN) {
        console.error('TELEGRAM_BOT_TOKEN is not available in answerCallbackQuery.');
        return;
    }
    const url = `${TELEGRAM_API_BASE_URL}${TELEGRAM_BOT_TOKEN}/answerCallbackQuery`;
    try {
        await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                callback_query_id: callbackQueryId,
                text: text,
                show_alert: showAlert
            })
        });
    } catch (error) {
        console.error('خطا در پاسخ به Callback Query:', error);
    }
}

async function sendPhoto(chatId, photoUrl, caption = '', TELEGRAM_BOT_TOKEN) {
    const url = `${TELEGRAM_API_BASE_URL}${TELEGRAM_BOT_TOKEN}/sendPhoto`;

    try {
        console.log("📥 شروع دانلود عکس از:", photoUrl);

        const response = await fetch(photoUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0',
                'Accept': 'image/*,*/*'
            }
        });

        if (!response.ok) {
            throw new Error(`دانلود عکس ناموفق بود: HTTP ${response.status}`);
        }

        let contentType = response.headers.get('content-type');
        if (!contentType || !contentType.startsWith('image/')) {
            console.log("⚠️ نوع فایل تشخیص داده نشد، تغییر به image/jpeg");
            contentType = 'image/jpeg';
        }

        const buffer = await response.arrayBuffer();

        if (buffer.byteLength < 500) {
            throw new Error('⚠️ فایل دریافت شده خالی یا خراب است');
        }

        console.log(`✅ عکس دریافت شد! حجم: ${buffer.byteLength} بایت`);

        const blob = new Blob([buffer], { type: contentType });

        const formData = new FormData();
        formData.append('chat_id', String(chatId));
        formData.append('photo', blob, 'instagram.jpg');

        if (caption) {
            formData.append('caption', caption);
            formData.append('parse_mode', 'Markdown');
        }

        console.log("📤 درحال آپلود عکس به تلگرام...");
        const uploadRequest = await fetch(url, { method: 'POST', body: formData });
        const result = await uploadRequest.json();

        console.log("📡 نتیجه تلگرام:", result);

        if (!result.ok) {
            throw new Error(result.description || 'تلگرام فایل را قبول نکرد');
        }

        console.log("✅ عکس با موفقیت برای کاربر ارسال شد");
        return true;

    } catch (error) {
        console.error("❌ خطای ارسال عکس:", error.message);

        await sendMessage(
            chatId,
            `❌ خطا در ارسال عکس\n🔧 ${error.message}\n📎 لینک اصلی:\n${photoUrl}`,
            {},
            TELEGRAM_BOT_TOKEN
        );

        return false;
    }
}


async function sendVideo(chatId, videoUrl, caption = '', TELEGRAM_BOT_TOKEN) {
    const url = `${TELEGRAM_API_BASE_URL}${TELEGRAM_BOT_TOKEN}/sendVideo`;
    
    try {
        const directRes = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: chatId,
                video: videoUrl,
                caption: caption,
                parse_mode: 'Markdown'
            })
        });
        
        if (directRes.ok) {
            console.log('✅ Video sent via direct URL');
            return;
        }
    } catch (err) {
        console.log('⚠️ Direct URL failed, fallback to upload');
    }
    
    try {
        const videoResponse = await fetch(videoUrl);
        if (!videoResponse.ok) throw new Error('Failed to fetch video');
        
        const videoBlob = await videoResponse.blob();
        const formData = new FormData();
        formData.append('chat_id', chatId);
        formData.append('video', videoBlob, 'video.mp4');
        if (caption) formData.append('caption', caption);

        await fetch(url, { method: 'POST', body: formData });
        
    } catch (error) {
        console.error('❌ Error uploading video:', error);
        await sendMessage(chatId, '❌ خطا در ارسال ویدئو', {}, TELEGRAM_BOT_TOKEN);
    }
}

async function sendPhotoByFileId(chatId, fileId, caption = '', TELEGRAM_BOT_TOKEN, maxRetries = 2) {
    if (!TELEGRAM_BOT_TOKEN) {
        console.error('TELEGRAM_BOT_TOKEN is not available in sendPhotoByFileId.');
        return { success: false, error: 'Bot token missing' };
    }

    const url = `${TELEGRAM_API_BASE_URL}${TELEGRAM_BOT_TOKEN}/sendPhoto`;
    const options = {
        chat_id: chatId,
        photo: fileId,
        caption: caption,
        parse_mode: 'Markdown'
    };

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 15000);

            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(options),
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            if (response.ok) {
                const data = await response.json();
                console.log(`✅ Photo sent successfully via file_id (attempt ${attempt})`);
                return { success: true, message: data.result };
            } else {
                const errorData = await response.json();
                console.warn(`⚠️ Telegram API error (attempt ${attempt}):`, errorData);
                
                if (response.status === 400 || response.status === 403) {
                    return { 
                        success: false, 
                        error: `Telegram API error: ${errorData.description || response.status}` 
                    };
                }
                
                if (attempt < maxRetries) {
                    await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
                }
            }
        } catch (error) {
            console.error(`❌ Network error (attempt ${attempt}):`, error);
            
            if (attempt < maxRetries) {
                await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
            } else {
                return { success: false, error: `Network error: ${error.message}` };
            }
        }
    }

    return { success: false, error: 'All retry attempts failed' };
}

async function sendVideoByFileId(chatId, fileId, caption = '', TELEGRAM_BOT_TOKEN, maxRetries = 2) {
    if (!TELEGRAM_BOT_TOKEN) {
        console.error('TELEGRAM_BOT_TOKEN is not available in sendVideoByFileId.');
        return { success: false, error: 'Bot token missing' };
    }

    const url = `${TELEGRAM_API_BASE_URL}${TELEGRAM_BOT_TOKEN}/sendVideo`;
    const options = {
        chat_id: chatId,
        video: fileId,
        caption: caption,
        parse_mode: 'Markdown'
    };

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 30000);

            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(options),
                signal: controller.signal
            });

            clearTimeout(timeoutId);

            if (response.ok) {
                const data = await response.json();
                console.log(`✅ Video sent successfully via file_id (attempt ${attempt})`);
                return { success: true, message: data.result };
            } else {
                const errorData = await response.json();
                console.warn(`⚠️ Telegram API error (attempt ${attempt}):`, errorData);
                
                if (response.status === 400 || response.status === 403) {
                    return { 
                        success: false, 
                        error: `Telegram API error: ${errorData.description || response.status}` 
                    };
                }
                
                if (attempt < maxRetries) {
                    await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
                }
            }
        } catch (error) {
            console.error(`❌ Network error (attempt ${attempt}):`, error);
            
            if (attempt < maxRetries) {
                await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
            } else {
                return { success: false, error: `Network error: ${error.message}` };
            }
        }
    }

    return { success: false, error: 'All retry attempts failed' };
}

async function deleteMessage(chatId, messageId, TELEGRAM_BOT_TOKEN) {
    if (!TELEGRAM_BOT_TOKEN) {
        console.error('TELEGRAM_BOT_TOKEN is not available in deleteMessage.');
        return;
    }
    const url = `${TELEGRAM_API_BASE_URL}${TELEGRAM_BOT_TOKEN}/deleteMessage`;
    try {
        await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, message_id: messageId })
        });
    } catch (error) {
        console.error('خطا در حذف پیام:', error);
    }
}

async function isUserMember(chatId, userId, TELEGRAM_BOT_TOKEN) {
    if (!TELEGRAM_BOT_TOKEN) return false;
    const url = `${TELEGRAM_API_BASE_URL}${TELEGRAM_BOT_TOKEN}/getChatMember?chat_id=${chatId}&user_id=${userId}`;
    try {
        const response = await fetch(url);
        const data = await response.json();
        return data.ok && (
            data.result.status === 'member' ||
            data.result.status === 'administrator' ||
            data.result.status === 'creator'
        );
    } catch (error) {
        console.error(`خطا در بررسی عضویت برای چت ${chatId} و کاربر ${userId}:`, error);
        return false;
    }
}

// --- KV Storage Helper Functions ---

async function getStoredAdmins(STORAGE) {
    const admins = await STORAGE.get(ADMIN_IDS_KEY);
    return admins ? JSON.parse(admins) : [];
}

async function getStoredChannels(STORAGE) {
    const channels = await STORAGE.get(LOCKED_CHANNELS_KEY);
    return channels ? JSON.parse(channels) : [];
}

async function getStoredGroups(STORAGE) {
    const groups = await STORAGE.get(LOCKED_GROUPS_KEY);
    return groups ? JSON.parse(groups) : [];
}

async function checkIfChatIsLocked(STORAGE, chatId) {
    const lockedChannels = await getStoredChannels(STORAGE);
    const lockedGroups = await getStoredGroups(STORAGE);
    return lockedChannels.includes(chatId.toString()) || lockedGroups.includes(chatId.toString());
}

async function checkUserMembershipInLockedChats(STORAGE, TELEGRAM_BOT_TOKEN, userId) {
    const lockedChannels = await getStoredChannels(STORAGE);
    const lockedGroups = await getStoredGroups(STORAGE);

    for (const channelId of lockedChannels) {
        if (!await isUserMember(channelId, userId, TELEGRAM_BOT_TOKEN)) {
            return false;
        }
    }
    for (const groupId of lockedGroups) {
        if (!await isUserMember(groupId, userId, TELEGRAM_BOT_TOKEN)) {
            return false;
        }
    }
    return true;
}

async function getLockedChannelLinks(STORAGE) {
    const channels = await getStoredChannels(STORAGE);
    if (channels.length === 0) return 'هیچ کانالی قفل نشده است.';
    return channels.map(id => `\`${id}\``).join('\n');
}

async function getLockedGroupLinks(STORAGE) {
    const groups = await getStoredGroups(STORAGE);
    if (groups.length === 0) return 'هیچ گروهی قفل نشده است.';
    return groups.map(id => `\`${id}\``).join('\n');
}

// --- STATS Functions ---

function getCurrentDateFormatted() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}${month}${day}`;
}

async function updateUserStats(STORAGE, userId) {
    const today = getCurrentDateFormatted();
    const activeKey = `${ACTIVE_USERS_PREFIX}${today}`;
    const newKey = `${NEW_USERS_PREFIX}${today}`;

    let totalUsersRaw = await STORAGE.get(TOTAL_USERS_KEY);
    let totalUsersSet = new Set(totalUsersRaw ? JSON.parse(totalUsersRaw) : []);
    const isNewUserOverall = !totalUsersSet.has(userId);

    totalUsersSet.add(userId);
    await STORAGE.put(TOTAL_USERS_KEY, JSON.stringify(Array.from(totalUsersSet)));

    let activeUsersTodayRaw = await STORAGE.get(activeKey);
    let activeUsersTodaySet = new Set(activeUsersTodayRaw ? JSON.parse(activeUsersTodayRaw) : []);
    activeUsersTodaySet.add(userId);
    await STORAGE.put(activeKey, JSON.stringify(Array.from(activeUsersTodaySet)), { expirationTtl: 604800 });

    if (isNewUserOverall) {
        let newUsersTodayRaw = await STORAGE.get(newKey);
        let newUsersTodaySet = new Set(newUsersTodayRaw ? JSON.parse(newUsersTodayRaw) : []);
        newUsersTodaySet.add(userId);
        await STORAGE.put(newKey, JSON.stringify(Array.from(newUsersTodaySet)), { expirationTtl: 604800 });
    }
}

async function incrementTotalDownloads(STORAGE) {
    let currentDownloads = parseInt(await STORAGE.get(TOTAL_DOWNLOADS_KEY) || '0');
    currentDownloads++;
    await STORAGE.put(TOTAL_DOWNLOADS_KEY, currentDownloads.toString());
}

async function handleStatsCommand(chatId, STORAGE, TELEGRAM_BOT_TOKEN, isCallbackCall = false, messageId = null) {
    const totalUsersRaw = await STORAGE.get(TOTAL_USERS_KEY);
    const totalUsers = totalUsersRaw ? JSON.parse(totalUsersRaw).length : 0;

    const totalDownloads = parseInt(await STORAGE.get(TOTAL_DOWNLOADS_KEY) || '0');

    const today = getCurrentDateFormatted();
    const activeKeyToday = `${ACTIVE_USERS_PREFIX}${today}`;
    const activeUsersTodayRaw = await STORAGE.get(activeKeyToday);
    const activeUsersToday = activeUsersTodayRaw ? JSON.parse(activeUsersTodayRaw).length : 0;

    const newKeyToday = `${NEW_USERS_PREFIX}${today}`;
    const newUsersTodayRaw = await STORAGE.get(newKeyToday);
    const newUsersToday = newUsersTodayRaw ? JSON.parse(newUsersTodayRaw).length : 0;

    let activeUsersLast7Days = new Set();
    for (let i = 0; i < 7; i++) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const dateKey = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
        const usersRaw = await STORAGE.get(`${ACTIVE_USERS_PREFIX}${dateKey}`);
        if (usersRaw) {
            JSON.parse(usersRaw).forEach(userId => activeUsersLast7Days.add(userId));
        }
    }

    const statsMessage = `📈 گزارش جامع عملکرد ربات 📈

📅 آمار کلی:
┌─ 🤵 کاربران کل: ${totalUsers}
├─ 📥 دانلودها: ${totalDownloads}
├─ 🔥 فعال امروز: ${activeUsersToday}
├─ 🆕 جدید امروز: ${newUsersToday}
└─ 📊 فعال ۷ روز: ${activeUsersLast7Days.size}

📊 وضعیت فعلی:
• عملکرد: ✅ عالی
• سرعت: 🚀 بهینه
• وضعیت: 🌟 فعال

🔄 آخرین بروزرسانی: لحظه‌ای`;

    const backButtonKeyboard = {
        inline_keyboard: [
            [{ text: '🔙 بازگشت به پنل ادمین', callback_data: CB_BACK_TO_ADMIN_MAIN }]
        ]
    };

    if (isCallbackCall && messageId) {
        await editMessageText(chatId, messageId, statsMessage, { parse_mode: 'Markdown', reply_markup: backButtonKeyboard }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, statsMessage, { parse_mode: 'Markdown', reply_markup: backButtonKeyboard }, TELEGRAM_BOT_TOKEN);
    }
}

async function handleUserCreator(chatId, TELEGRAM_BOT_TOKEN, messageId = null) {
    const creatorText = `*👨‍💻 سازنده ربات:*\n\n` +
                        `این ربات با ❤️ توسط تیم Jacob Developer توسعه داده شده است.\n\n` +
                        `💡 *درباره ما:*\n` +
                        `ما یک تیم توسعه‌دهنده بات‌های تلگرامی هستیم که با سال‌ها تجربه در زمینه برنامه‌نویسی و توسعه ربات‌های حرفه‌ای فعالیت می‌کنیم.\n\n` +
                        `🔧 *خدمات ما:*\n` +
                        `• طراحی و توسعه ربات‌های تلگرامی\n` +
                        `• پیاده‌سازی سیستم‌های مدیریت محتوا\n` +
                        `• ساخت ربات‌های دانلود از شبکه‌های اجتماعی\n` +
                        `• توسعه ربات‌های تجاری و فروشگاهی\n\n` +
                        `📞 *ارتباط با ما:*\n` +
                        `برای سفارش ربات یا کسب اطلاعات بیشتر با استفاده از دکمه های زیر می‌توانید با ما در ارتباط باشید.\n` +
                        `_از اعتماد شما سپاسگزاریم_ 🙏`;

    const inlineKeyboard = {
        inline_keyboard: [
            [{ text: '📞 ارتباط با پشتیبانی', url: 'https://t.me/MrGolmakany' }],
            [{ text: '📢 کانال ما', url: 'https://t.me/JacobDevelope' }],
            [{ text: '🔙 بازگشت', callback_data: CB_BACK_TO_USER_MAIN }]
        ]
    };

    if (messageId) {
        await editMessageText(chatId, messageId, creatorText, { parse_mode: 'Markdown', reply_markup: inlineKeyboard }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, creatorText, { parse_mode: 'Markdown', reply_markup: inlineKeyboard }, TELEGRAM_BOT_TOKEN);
    }
}

async function handleUserHelp(chatId, TELEGRAM_BOT_TOKEN, messageId = null) {
    const helpText = `📚 راهنمای استفاده از ربات

تنها کافی است لینک پست اینستاگرام (عکس، ویدئو، ریلز) را برای من ارسال کنید. من به صورت خودکار آن را دانلود کرده و برای شما ارسال خواهم کرد.

⚠️ نکات مهم:
• لطفاً فقط لینک‌های مستقیم پست اینستاگرام را ارسال کنید
• از ارسال لینک پروفایل یا استوری‌ها به تنهایی خودداری کنید
• در صورت بروز هرگونه مشکل، می‌توانید با پشتیبانی در ارتباط باشید

💎 جهت ارتباط با پشتیبانی: @MrGolmakany`;

    const backButtonKeyboard = {
        inline_keyboard: [
            [{ text: '🔙 بازگشت', callback_data: CB_BACK_TO_USER_MAIN }]
        ]
    };

    if (messageId) {
        await editMessageText(chatId, messageId, helpText, { parse_mode: 'Markdown', reply_markup: backButtonKeyboard }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, helpText, { parse_mode: 'Markdown', reply_markup: backButtonKeyboard }, TELEGRAM_BOT_TOKEN);
    }
}

async function handleAdminSettings(chatId, TELEGRAM_BOT_TOKEN, messageId = null) {
    const settingsMessage = `🛠️ پنل تنظیمات پیشرفته\n\n⚙️ تنظیمات در دست توسعه:\n• تنظیمات اعلان‌ها\n• محدودیت‌های کاربران\n• تنظیمات خودکار\n• پیکربندی پیشرفته\n\n🔜 به زودی در دسترس خواهد شد`;

    const backButtonKeyboard = {
        inline_keyboard: [
            [{ text: '🔙 بازگشت به پنل ادمین', callback_data: CB_BACK_TO_ADMIN_MAIN }]
        ]
    };

    if (messageId) {
        await editMessageText(chatId, messageId, settingsMessage, { parse_mode: 'Markdown', reply_markup: backButtonKeyboard }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, settingsMessage, { parse_mode: 'Markdown', reply_markup: backButtonKeyboard }, TELEGRAM_BOT_TOKEN);
    }
}

async function handleAdminUsers(chatId, TELEGRAM_BOT_TOKEN, messageId = null) {
    const usersMessage = `*👥 پنل مدیریت کاربران:*\n\n` +
                         `این بخش برای مدیریت کاربران ربات است. قابلیت‌هایی مانند بلاک/آنبلاک کردن کاربران در حال توسعه هستند.`;

    const backButtonKeyboard = {
        inline_keyboard: [
            [{ text: '🔙 بازگشت به پنل ادمین', callback_data: CB_BACK_TO_ADMIN_MAIN }]
        ]
    };

    await editMessageText(chatId, messageId, usersMessage, { parse_mode: 'Markdown', reply_markup: backButtonKeyboard }, TELEGRAM_BOT_TOKEN);
}

async function handleAdminChannels(chatId, STORAGE, TELEGRAM_BOT_TOKEN, messageId = null, initiateAdd = false) {
    const currentChannels = await getStoredChannels(STORAGE);
    const inlineKeyboard = [];

    let channelsMessage = `🔗 مدیریت کانال‌های قفل\n\n`;

    if (currentChannels.length === 0) {
        channelsMessage += '📭 هیچ کانالی در لیست قفل شده وجود ندارد\n\n';
    } else {
        channelsMessage += `📋 کانال‌های قفل شده فعلی:\n`;
        currentChannels.forEach(id => {
            channelsMessage += `• ${id}\n`;
            inlineKeyboard.push([{ text: `🗑️ حذف ${id}`, callback_data: `${CB_REMOVE_CHANNEL_PREFIX}${id}` }]);
        });
        channelsMessage += '\n';
    }

    // دکمه افزودن کانال جدید
    inlineKeyboard.push([
        { text: '➕ افزودن کانال جدید', callback_data: CB_INITIATE_ADD_CHANNEL }
    ]);

    channelsMessage += `💡 برای افزودن کانال جدید، روی دکمه "➕ افزودن کانال جدید" کلیک کنید\n\n`;
    channelsMessage += `🔧 نکته: ربات باید در کانال ادمین باشد\n`;
    channelsMessage += `📝 شناسه کانال باید با -100 شروع شود (مثال: -1001234567890)`;

    inlineKeyboard.push(
        [{ text: '🔙 بازگشت به پنل ادمین', callback_data: CB_BACK_TO_ADMIN_MAIN }]
    );

    if (messageId) {
        await editMessageText(chatId, messageId, channelsMessage, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: inlineKeyboard } }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, channelsMessage, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: inlineKeyboard } }, TELEGRAM_BOT_TOKEN);
    }
}

async function handleInitiateAddChannel(chatId, TELEGRAM_BOT_TOKEN, STORAGE, messageId = null) {
    const adminStateKey = `${ADMIN_STATE_PREFIX}${chatId}`;
    await STORAGE.put(adminStateKey, 'awaiting_channel_id', { expirationTtl: 300 });

    const message = `➕ افزودن کانال جدید\n\n` +
                   `لطفاً شناسه کانال را ارسال کنید:\n\n` +
                   `📝 مثال:\n` +
                   `• -1001234567890\n` +
                   `• -1009876543210\n\n` +
                   `🔧 نکات مهم:\n` +
                   `• شناسه کانال باید با -100 شروع شود\n` +
                   `• ربات باید در کانال ادمین باشد\n` +
                   `• برای دریافت شناسه کانال، از @username_to_id_bot استفاده کنید\n\n` +
                   `❌ لغو عملیات: ارسال /cancel`;

    const inlineKeyboard = {
        inline_keyboard: [
            [{ text: '🔙 بازگشت', callback_data: CB_ADMIN_CHANNELS }]
        ]
    };

    if (messageId) {
        await editMessageText(chatId, messageId, message, { parse_mode: 'Markdown', reply_markup: inlineKeyboard }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, message, { parse_mode: 'Markdown', reply_markup: inlineKeyboard }, TELEGRAM_BOT_TOKEN);
    }
}

async function handleAdminGroups(chatId, STORAGE, TELEGRAM_BOT_TOKEN, messageId = null, initiateAdd = false) {
    const currentGroups = await getStoredGroups(STORAGE);
    const inlineKeyboard = [];

    let groupsMessage = `👥 مدیریت گروه‌های قفل\n\n`;

    if (currentGroups.length === 0) {
        groupsMessage += '📭 هیچ گروهی در لیست قفل شده وجود ندارد\n\n';
    } else {
        groupsMessage += `📋 گروه‌های قفل شده فعلی:\n`;
        currentGroups.forEach(id => {
            groupsMessage += `• ${id}\n`;
            inlineKeyboard.push([{ text: `🗑️ حذف ${id}`, callback_data: `${CB_REMOVE_GROUP_PREFIX}${id}` }]);
        });
        groupsMessage += '\n';
    }

    groupsMessage += `➕ افزودن گروه جدید:\nلطفاً شناسه گروه (مثال: -123456789) را ارسال کنید\n\n🔧 نکته فنی: ربات باید در گروه ادمین باشد\n❌ لغو: ارسال /cancel`;

    inlineKeyboard.push(
        [{ text: '🔙 بازگشت به پنل ادمین', callback_data: CB_BACK_TO_ADMIN_MAIN }]
    );

    const adminStateKey = `${ADMIN_STATE_PREFIX}${chatId}`;
    if (initiateAdd) {
        await STORAGE.put(adminStateKey, 'awaiting_group_id', { expirationTtl: 300 });
    } else {
        await STORAGE.delete(adminStateKey);
    }

    if (messageId) {
        await editMessageText(chatId, messageId, groupsMessage, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: inlineKeyboard } }, TELEGRAM_BOT_TOKEN);
    } else {
        await sendMessage(chatId, groupsMessage, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: inlineKeyboard } }, TELEGRAM_BOT_TOKEN);
    }
}
