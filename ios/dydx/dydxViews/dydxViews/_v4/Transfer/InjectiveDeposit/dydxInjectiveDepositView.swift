//
//  dydxInjectiveDepositView.swift
//  dydxViews
//

import SwiftUI
import PlatformUI
import Utilities

public class dydxInjectiveDepositViewModel: PlatformViewModel {
    public enum State {
        case empty
        case ready
        case sending
        case failed
        case depositing
        case sent
        case delayed
    }

    @Published public var state: State = .empty
    @Published public var amount: String?
    @Published public var errorMessage: String?
    @Published public var sendAction: (() -> Void)?
    @Published public var doneAction: (() -> Void)?

    public init(state: State = .empty, amount: String? = nil, errorMessage: String? = nil) {
        self.state = state
        self.amount = amount
        self.errorMessage = errorMessage
    }

    public static var previewValue: dydxInjectiveDepositViewModel {
        dydxInjectiveDepositViewModel(state: .ready, amount: "1,250.00")
    }

    public override func createView(parentStyle: ThemeStyle = ThemeStyle.defaultStyle, styleKey: String? = nil) -> PlatformUI.PlatformView {
        PlatformView(viewModel: self, parentStyle: parentStyle, styleKey: styleKey) { [weak self] _ in
            guard let self = self else { return AnyView(PlatformView.nilView) }
            return dydxInjectiveDepositView(viewModel: self).wrappedInAnyView()
        }
    }
}

private struct dydxInjectiveDepositView: View {
    @ObservedObject var viewModel: dydxInjectiveDepositViewModel

    // TODO(localization): move the copy in this view to v4-localization keys
    private var isSending: Bool {
        viewModel.state == .sending
    }

    private var titleText: String {
        switch viewModel.state {
        case .empty, .ready, .sending, .failed: return "Complete your deposit"
        case .depositing: return "Deposit to trading account"
        case .sent: return "Deposit complete"
        case .delayed: return "USDC sent to dYdX"
        }
    }

    private var bodyText: String {
        switch viewModel.state {
        case .empty:
            return "No USDC is waiting on Injective."
        case .ready, .sending, .failed:
            return "\(viewModel.amount ?? "--") USDC is waiting on Injective. Send it to dYdX to start trading."
        case .depositing:
            return "Your USDC is on its way to your trading account. This usually takes less than a minute. You can close this screen."
        case .sent:
            return "Your deposit is complete."
        case .delayed:
            return "Your funds are on dYdX and will be added to your trading account shortly."
        }
    }

    private var buttonText: String {
        switch viewModel.state {
        case .ready: return "Send USDC to dYdX"
        case .sending: return "Sending…"
        case .depositing: return "Close"
        case .failed: return "Try again"
        case .empty, .sent, .delayed: return "Done"
        }
    }

    private var icon: some View {
        let isError = viewModel.state == .failed
        let name = isError ? "icon_error" : "icon_transfer_deposit"
        return Image(name, bundle: .dydxView)
            .resizable()
            .templateColor(isError ? .colorRed : .colorPurple)
            .scaledToFit()
            .frame(width: 32, height: 32)
            .padding(.all, 20)
            .themeColor(background: .layer3)
            .clipShape(.circle)
    }

    private var button: some View {
        let isSendAction = viewModel.state == .ready || viewModel.state == .failed
        let content = Text(buttonText)
            .themeFont(fontType: .base, fontSize: .medium)
            .themeColor(foreground: isSending ? .textTertiary : .textPrimary)
        return PlatformButtonViewModel(content: content.wrappedViewModel,
                                       type: .defaultType(),
                                       state: isSending ? .disabled : .primary,
                                       action: { (isSendAction ? viewModel.sendAction : viewModel.doneAction)?() })
            .createView()
    }

    private var closeButton: some View {
        PlatformButtonViewModel(content: PlatformIconViewModel(type: .asset(name: "icon_cancel", bundle: Bundle.dydxView),
                                                               clip: .circle(background: .layer3, spacing: 24, borderColor: .layer6),
                                                               size: CGSize(width: 42, height: 42)),
                                type: .iconType,
                                action: { viewModel.doneAction?() })
            .createView()
    }

    var body: some View {
        VStack(spacing: 24) {
            icon
            VStack(spacing: 8) {
                Text(titleText)
                    .themeFont(fontType: .plus, fontSize: .largest)
                    .themeColor(foreground: .textPrimary)
                    .multilineTextAlignment(.center)
                Text(bodyText)
                    .themeFont(fontType: .base, fontSize: .small)
                    .themeColor(foreground: .textTertiary)
                    .multilineTextAlignment(.center)
                if viewModel.state == .failed, let errorMessage = viewModel.errorMessage {
                    Text(errorMessage)
                        .themeFont(fontType: .base, fontSize: .small)
                        .themeColor(foreground: .colorRed)
                        .multilineTextAlignment(.center)
                }
            }
            button
        }
        .padding(.horizontal, 24)
        .padding(.top, 48)
        .padding(.bottom, max((viewModel.safeAreaInsets?.bottom ?? 0), 24))
        .overlay(alignment: .topTrailing) {
            closeButton
                .padding([.top, .trailing], 16)
        }
        .themeColor(background: .layer4)
        .makeSheet(sheetStyle: .fitSize)
        .ignoresSafeArea(edges: [.bottom])
    }
}

#Preview("Ready") {
    dydxInjectiveDepositViewModel.previewValue.createView()
}

#Preview("Large amount") {
    dydxInjectiveDepositViewModel(state: .ready, amount: "123,456,789.12").createView()
}

#Preview("Sending") {
    dydxInjectiveDepositViewModel(state: .sending, amount: "1.00").createView()
}

#Preview("Failed") {
    dydxInjectiveDepositViewModel(
        state: .failed,
        amount: "1,250.00",
        errorMessage: "Not enough INJ to pay for gas. Send at least 0.00045 INJ to inj17w0adeg64ky0daxwd2ugyuneellmjgnxf5vkec."
    ).createView()
}

#Preview("Depositing") {
    dydxInjectiveDepositViewModel(state: .depositing, amount: "1,250.00").createView()
}

#Preview("Sent") {
    dydxInjectiveDepositViewModel(state: .sent, amount: "1,250.00").createView()
}

#Preview("Delayed") {
    dydxInjectiveDepositViewModel(state: .delayed, amount: "1,250.00").createView()
}

#Preview("Empty") {
    dydxInjectiveDepositViewModel(state: .empty).createView()
}
