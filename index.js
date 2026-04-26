const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');

const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  entersState,
  VoiceConnectionStatus,
  NoSubscriberBehavior
} = require('@discordjs/voice');

const play = require('play-dl');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

const TOKEN = process.env.TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;

const queues = new Map();

function getButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('pause').setLabel('⏸').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('resume').setLabel('▶️').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('skip').setLabel('⏭').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('stop').setLabel('⏹').setStyle(ButtonStyle.Danger)
  );
}

async function playSong(guild, channel) {
  const queue = queues.get(guild.id);
  if (!queue) return;

  if (queue.songs.length === 0) {
    queue.connection.destroy();
    queues.delete(guild.id);
    return;
  }

  const song = queue.songs[0];

  try {
    const stream = await play.stream(song.url);

    const resource = createAudioResource(stream.stream, {
      inputType: stream.type,
      inlineVolume: true
    });

    resource.volume.setVolume(1);

    queue.player.play(resource);

    await channel.send({
      content: `🎵 Playing: **${song.title}**`,
      components: [getButtons()]
    });

    queue.player.once(AudioPlayerStatus.Idle, () => {
      queue.songs.shift();
      playSong(guild, channel);
    });

  } catch (err) {
    console.log(err);
    queue.songs.shift();
    playSong(guild, channel);
  }
}

const commands = [
  new SlashCommandBuilder().setName('play').setDescription('Play song')
    .addStringOption(o => o.setName('query').setRequired(true))
];

const rest = new REST({ version: '10' }).setToken(TOKEN);

(async () => {
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
  console.log("✅ Commands ready");
})();

client.on('interactionCreate', async interaction => {

  if (interaction.isChatInputCommand()) {
    const voice = interaction.member.voice.channel;
    if (!voice) return interaction.reply("❌ Join VC");

    let queue = queues.get(interaction.guild.id);

    if (interaction.commandName === 'play') {
      await interaction.deferReply();

      const query = interaction.options.getString('query');
      const r = await play.search(query, { limit: 1 });

      if (!r.length) return interaction.editReply("❌ Not found");

      const song = { title: r[0].title, url: r[0].url };

      if (!queue) {
        queue = {
          connection: null,
          player: createAudioPlayer({
            behaviors: {
              noSubscriber: NoSubscriberBehavior.Play
            }
          }),
          songs: []
        };

        queues.set(interaction.guild.id, queue);

        const conn = joinVoiceChannel({
          channelId: voice.id,
          guildId: interaction.guild.id,
          adapterCreator: interaction.guild.voiceAdapterCreator
        });

        await entersState(conn, VoiceConnectionStatus.Ready, 30000);

        queue.connection = conn;
        conn.subscribe(queue.player);
      }

      queue.songs.push(song);
      if (queue.songs.length === 1) playSong(interaction.guild, interaction.channel);

      return interaction.editReply(`✅ Added: ${song.title}`);
    }
  }

  if (interaction.isButton()) {
    const queue = queues.get(interaction.guild.id);
    if (!queue) return interaction.reply({ content: "❌ No music", ephemeral: true });

    if (interaction.customId === 'pause') {
      queue.player.pause();
      return interaction.reply({ content: "⏸ Paused", ephemeral: true });
    }

    if (interaction.customId === 'resume') {
      queue.player.unpause();
      return interaction.reply({ content: "▶️ Resumed", ephemeral: true });
    }

    if (interaction.customId === 'skip') {
      queue.player.stop();
      return interaction.reply({ content: "⏭ Skipped", ephemeral: true });
    }

    if (interaction.customId === 'stop') {
      queue.connection.destroy();
      queues.delete(interaction.guild.id);
      return interaction.reply({ content: "⏹ Stopped", ephemeral: true });
    }
  }
});

client.once('ready', () => {
  console.log(`✅ Logged in as ${client.user.tag}`);
});

client.login(TOKEN);
