// Ações do painel -> endpoints da Evolution API (lista fechada; nada fora daqui é repassado).
// ":instance" é substituído pelo nome da instância configurada.
// "paths" pode ter mais de um caminho: se o primeiro responder 404, tenta o próximo
// (ex.: versões diferentes da Evolution API usam sendWhatsAppAudio ou sendAudio).

export const ACTIONS = {
  // Mensagens
  sendText: { method: 'POST', paths: ['/message/sendText/:instance'] },
  sendMedia: { method: 'POST', paths: ['/message/sendMedia/:instance'] },
  sendAudio: { method: 'POST', paths: ['/message/sendWhatsAppAudio/:instance', '/message/sendAudio/:instance'] },
  sendSticker: { method: 'POST', paths: ['/message/sendSticker/:instance'] },
  sendPtv: { method: 'POST', paths: ['/message/sendPtv/:instance'] },
  sendLocation: { method: 'POST', paths: ['/message/sendLocation/:instance'] },
  sendContact: { method: 'POST', paths: ['/message/sendContact/:instance'] },
  sendPoll: { method: 'POST', paths: ['/message/sendPoll/:instance'] },
  sendReaction: { method: 'POST', paths: ['/message/sendReaction/:instance'] },

  // Interativos
  sendButtons: { method: 'POST', paths: ['/message/sendButtons/:instance'] },
  sendList: { method: 'POST', paths: ['/message/sendList/:instance'] },
  sendCarousel: { method: 'POST', paths: ['/message/sendCarousel/:instance'] },

  // Grupos
  groupCreate: { method: 'POST', paths: ['/group/create/:instance'] },
  groupFetchAll: { method: 'GET', paths: ['/group/fetchAllGroups/:instance'] },
  groupInfo: { method: 'GET', paths: ['/group/findGroupInfos/:instance'] },
  groupParticipants: { method: 'GET', paths: ['/group/participants/:instance'] },
  groupInviteCode: { method: 'GET', paths: ['/group/inviteCode/:instance'] },
  groupUpdateParticipants: { method: 'POST', paths: ['/group/updateParticipant/:instance'] },
  groupUpdateSubject: { method: 'POST', paths: ['/group/updateGroupSubject/:instance'] },
  groupUpdateDescription: { method: 'POST', paths: ['/group/updateGroupDescription/:instance'] },
  groupLeave: { method: 'DELETE', paths: ['/group/leaveGroup/:instance'] },

  // Chat e perfil
  checkNumbers: { method: 'POST', paths: ['/chat/whatsappNumbers/:instance'] },
  markAsRead: { method: 'POST', paths: ['/chat/markMessageAsRead/:instance'] },
  sendPresence: { method: 'POST', paths: ['/chat/sendPresence/:instance'] },
  blockUser: { method: 'POST', paths: ['/chat/updateBlockStatus/:instance'] },
  fetchProfile: { method: 'POST', paths: ['/chat/fetchProfile/:instance'] },
  profilePicture: { method: 'POST', paths: ['/chat/fetchProfilePictureUrl/:instance'] },
  updateProfileName: { method: 'POST', paths: ['/chat/updateProfileName/:instance'] },
  updateProfileStatus: { method: 'POST', paths: ['/chat/updateProfileStatus/:instance'] },
  findContacts: { method: 'POST', paths: ['/chat/findContacts/:instance'] },
  findChats: { method: 'POST', paths: ['/chat/findChats/:instance'] },

  // Instância e webhook
  fetchInstances: { method: 'GET', paths: ['/instance/fetchInstances'] },
  connectionState: { method: 'GET', paths: ['/instance/connectionState/:instance'] },
  restart: { method: 'POST', paths: ['/instance/restart/:instance'] },
  logout: { method: 'DELETE', paths: ['/instance/logout/:instance'] },
  findWebhook: { method: 'GET', paths: ['/webhook/find/:instance'] },
};
