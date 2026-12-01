#pragma once
// A link as a QR code a phone reads (Training's remote, a tournament's page).
#include "Theme.hxx"
#include "../third_party/qrcodegen/qrcodegen.hpp"
#include <imgui.h>
#include <string>

namespace sf4e { namespace ui {
// White square with a quiet border, black modules: what a phone camera reads at any theme.
inline float QrSide(const std::string& text) {
    if(text.empty())return 0;
    const auto qr=qrcodegen::QrCode::encodeText(text.c_str(),qrcodegen::QrCode::Ecc::MEDIUM);
    return (qr.getSize()+8)*4*Scale();
}
inline void DrawQrCode(const std::string& text) {
    if(text.empty())return;
    const auto qr=qrcodegen::QrCode::encodeText(text.c_str(),qrcodegen::QrCode::Ecc::MEDIUM);
    const float cell=4*Scale(),border=4*cell,side=qr.getSize()*cell+2*border;
    const ImVec2 at=ImGui::GetCursorScreenPos();
    auto* draw=ImGui::GetWindowDrawList();
    draw->AddRectFilled(at,ImVec2(at.x+side,at.y+side),IM_COL32_WHITE);
    for(int y=0;y<qr.getSize();++y)for(int x=0;x<qr.getSize();++x)if(qr.getModule(x,y))
        draw->AddRectFilled(ImVec2(at.x+border+x*cell,at.y+border+y*cell),ImVec2(at.x+border+(x+1)*cell,at.y+border+(y+1)*cell),IM_COL32_BLACK);
    ImGui::Dummy(ImVec2(side,side));
}
} }
